import {
  generateSessionToken,
  hashSessionToken,
  verifySessionToken,
} from "@/lib/auth/token";
import { analyzeIntegrityEvents } from "@/lib/flags/analyzer";
import { ASSESSMENT_PROBLEM } from "@/lib/problem";
import {
  calculateExpirationTime,
  evaluateSubmissionDeadline,
  getAssessmentDurationSeconds,
  getSubmissionGraceSeconds,
} from "@/lib/timer/deadline";
import {
  validateCandidateInput,
  validateSubmissionInput,
  validateTelemetryBatch,
  validateUploadEvidenceInput,
} from "@/lib/validation/schemas";
import {
  type IEvidenceBlobStore,
  PrivateFileEvidenceStore,
} from "@/lib/evidence/blobStore";
import type {
  ISessionRepository,
  ListSessionsFilter,
} from "@/repositories/interfaces";
import type {
  ReviewerEvidenceItem,
  ReviewerSessionDetail,
  ReviewerSessionSummary,
  SessionStatus,
  StartSessionResponse,
  SupportedLanguage,
} from "@/types/assessment";

class ServiceErrorClass extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

// Next.js bundles each route separately, while the service instances are cached on
// globalThis (see container.ts). Pin the error class to the same global so every
// bundle compares against one constructor and `instanceof` keeps working.
const errorGlobal = globalThis as unknown as {
  __proctorServiceError?: typeof ServiceErrorClass;
};
export const ServiceError = (errorGlobal.__proctorServiceError ??= ServiceErrorClass);
export type ServiceError = ServiceErrorClass;

/**
 * `instanceof ServiceError` alone is unreliable when a cached service instance was
 * created by another route bundle (or an older dev hot-reload). Fall back to the
 * class's public shape so API errors still map to their real status code.
 */
export function isServiceError(err: unknown): err is ServiceError {
  if (err instanceof ServiceError) return true;
  if (typeof err !== "object" || err === null) return false;
  const candidate = err as {
    name?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  return (
    candidate.name === "ServiceError" &&
    typeof candidate.statusCode === "number" &&
    Number.isInteger(candidate.statusCode) &&
    typeof candidate.code === "string" &&
    candidate.code.length > 0 &&
    typeof candidate.message === "string"
  );
}

export class AssessmentService {
  constructor(
    private readonly repo: ISessionRepository,
    private readonly clock: () => Date = () => new Date(),
    private readonly blobStore: IEvidenceBlobStore = new PrivateFileEvidenceStore()
  ) {}

  /**
   * Sweep overdue IN_PROGRESS sessions whose grace window has already elapsed.
   */
  async sweepExpiredSessions(): Promise<number> {
    const now = this.clock();
    const graceMs = getSubmissionGraceSeconds() * 1000;
    const cutoff = new Date(now.getTime() - graceMs);
    return this.repo.expireOverdueSessions(cutoff);
  }

  /**
   * UC-01: Initialize candidate session after validating name, email, and mandatory consent.
   */
  async startSession(rawInput: unknown): Promise<StartSessionResponse> {
    const parsed = validateCandidateInput(rawInput);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message || "Invalid candidate onboarding input",
        parsed.error.flatten().fieldErrors
      );
    }

    const { name, email, webcamConsent, screenConsent } = parsed.data;
    const startedAt = this.clock();
    const durationSeconds = getAssessmentDurationSeconds();
    const expiresAt = calculateExpirationTime(startedAt, durationSeconds);

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);

    const session = await this.repo.createSessionWithConsent({
      candidateName: name,
      candidateEmail: email,
      sessionTokenHash: tokenHash,
      startedAt,
      expiresAt,
      webcamConsent,
      screenConsent,
      defaultLanguage: "python",
      initialCode: ASSESSMENT_PROBLEM.starterCode.python,
    });

    return {
      sessionId: session.id,
      sessionToken: rawToken,
      startedAt: session.startedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      durationSeconds,
      status: session.status,
    };
  }

  /**
   * Authoritative candidate session status lookup (validates token to prevent IDOR).
   */
  async getCandidateSessionState(sessionId: string, rawToken: string) {
    await this.sweepExpiredSessions();

    const session = await this.repo.findSessionById(sessionId, true);
    if (!session) {
      throw new ServiceError(404, "SESSION_NOT_FOUND", "Assessment session not found");
    }

    if (!verifySessionToken(rawToken, session.sessionTokenHash)) {
      throw new ServiceError(
        401,
        "INVALID_SESSION_TOKEN",
        "Unauthorized: invalid or missing session token"
      );
    }

    const now = this.clock();
    const deadline = evaluateSubmissionDeadline(session.expiresAt, now);

    // If hard-expired while still IN_PROGRESS, transition immediately
    let effectiveStatus: SessionStatus = session.status;
    if (session.status === "IN_PROGRESS" && deadline.isHardExpired) {
      await this.repo.atomicFinalizeSession({
        sessionId: session.id,
        finalStatus: "EXPIRED",
        submittedCode: session.submittedCode ?? "",
        language: session.language,
        submittedAt: now,
        submissionSource: "SYSTEM_EXPIRATION",
      });
      effectiveStatus = "EXPIRED";
    }

    return {
      sessionId: session.id,
      candidateName: session.candidate?.name ?? "Candidate",
      status: effectiveStatus,
      startedAt: session.startedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      submittedAt: session.submittedAt ? session.submittedAt.toISOString() : null,
      serverNow: now.toISOString(),
      language: session.language,
      submittedCode: session.submittedCode ?? ASSESSMENT_PROBLEM.starterCode[session.language],
      problem: ASSESSMENT_PROBLEM,
    };
  }

  /**
   * Persist draft code during active assessment so browser refresh preserves candidate progress
   * while server clock remains strictly authoritative.
   */
  async saveCandidateDraft(
    sessionId: string,
    rawToken: string,
    code: string,
    language: SupportedLanguage
  ) {
    const session = await this.repo.findSessionById(sessionId, false);
    if (!session) {
      throw new ServiceError(404, "SESSION_NOT_FOUND", "Session not found");
    }
    if (!verifySessionToken(rawToken, session.sessionTokenHash)) {
      throw new ServiceError(401, "INVALID_SESSION_TOKEN", "Unauthorized session token");
    }
    if (session.status !== "IN_PROGRESS") {
      throw new ServiceError(409, "SESSION_FINALIZED", "Session is already finalized");
    }
    const deadline = evaluateSubmissionDeadline(session.expiresAt, this.clock());
    if (deadline.isHardExpired) {
      throw new ServiceError(410, "SESSION_EXPIRED", "Assessment time has expired");
    }
    await this.repo.saveDraftCode(sessionId, code.slice(0, 100_000), language);
    return { saved: true };
  }

  /**
   * UC-02 / UC-03: Receive and persist batched integrity telemetry events with stable ID deduplication.
   */
  async recordTelemetryEvents(rawInput: unknown) {
    const parsed = validateTelemetryBatch(rawInput);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "INVALID_TELEMETRY_PAYLOAD",
        parsed.error.issues[0]?.message || "Invalid telemetry batch payload",
        parsed.error.flatten()
      );
    }

    const { sessionId, sessionToken, events } = parsed.data;
    const session = await this.repo.findSessionById(sessionId, false);
    if (!session) {
      throw new ServiceError(404, "SESSION_NOT_FOUND", "Assessment session not found");
    }

    if (!verifySessionToken(sessionToken, session.sessionTokenHash)) {
      throw new ServiceError(
        401,
        "INVALID_SESSION_TOKEN",
        "Unauthorized: invalid session token"
      );
    }

    const serverNow = this.clock();

    // Allow flushing final queued telemetry events up to 2 minutes after expiration/submission,
    // so offline recovery flushes right around auto-submit aren't lost, while blocking stale abuse.
    const postExpiryFlushWindowMs = 120 * 1000;
    if (
      serverNow.getTime() >
      session.expiresAt.getTime() + postExpiryFlushWindowMs
    ) {
      throw new ServiceError(
        410,
        "TELEMETRY_WINDOW_CLOSED",
        "Session telemetry ingestion window has closed"
      );
    }

    const records = events.map((ev) => ({
      id: ev.id,
      sessionId,
      eventType: ev.eventType,
      clientTimestamp: new Date(ev.clientTimestamp),
      serverTimestamp: serverNow,
      metadata: JSON.stringify(ev.metadata ?? {}),
    }));

    const result = await this.repo.insertTelemetryEvents(records);

    return {
      sessionId,
      acceptedCount: result.inserted,
      duplicateCount: result.duplicatesSkipped,
      serverTimestamp: serverNow.toISOString(),
    };
  }

  /**
   * Securely upload and associate a suspicious-activity snapshot or screen recording
   * with the verified candidate session.
   */
  async recordEvidence(rawInput: unknown) {
    const parsed = validateUploadEvidenceInput(rawInput);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "INVALID_EVIDENCE_PAYLOAD",
        parsed.error.issues[0]?.message || "Invalid evidence upload payload",
        parsed.error.flatten().fieldErrors
      );
    }

    const {
      id,
      sessionId,
      sessionToken,
      violationType,
      mediaType,
      mimeType,
      base64Data,
      durationMs,
      clientTimestamp,
      metadata,
    } = parsed.data;

    const session = await this.repo.findSessionById(sessionId, false);
    if (!session) {
      throw new ServiceError(
        404,
        "SESSION_NOT_FOUND",
        "Assessment session not found"
      );
    }

    if (!verifySessionToken(sessionToken, session.sessionTokenHash)) {
      throw new ServiceError(
        401,
        "INVALID_SESSION_TOKEN",
        "Unauthorized: invalid session token"
      );
    }

    const serverNow = this.clock();
    const postExpiryFlushWindowMs = 120 * 1000;
    if (
      serverNow.getTime() >
      session.expiresAt.getTime() + postExpiryFlushWindowMs
    ) {
      throw new ServiceError(
        410,
        "EVIDENCE_WINDOW_CLOSED",
        "Session evidence ingestion window has closed"
      );
    }

    // Deduplicate before writing binary blob if evidence ID already exists
    const existing = await this.repo.findEvidenceById(id);
    if (existing) {
      return {
        evidenceId: existing.id,
        sessionId: existing.sessionId,
        inserted: false,
        byteSize: existing.byteSize,
        serverTimestamp: existing.serverTimestamp.toISOString(),
      };
    }

    // Strip optional `data:<mime>;base64,` prefix
    const commaIdx = base64Data.indexOf(",");
    const pureBase64 =
      base64Data.startsWith("data:") && commaIdx !== -1
        ? base64Data.slice(commaIdx + 1)
        : base64Data;

    const binaryBuffer = Buffer.from(pureBase64, "base64");
    if (binaryBuffer.byteLength === 0) {
      throw new ServiceError(
        400,
        "EMPTY_MEDIA_BUFFER",
        "Decoded evidence media buffer is empty"
      );
    }
    if (binaryBuffer.byteLength > 5 * 1024 * 1024) {
      throw new ServiceError(
        413,
        "EVIDENCE_TOO_LARGE",
        "Evidence media exceeds 5MB limit"
      );
    }

    const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
    const storageKey = await this.blobStore.saveBlob(
      sessionId,
      id,
      cleanMime,
      binaryBuffer
    );

    const saved = await this.repo.insertEvidenceRecord({
      id,
      sessionId,
      violationType,
      mediaType,
      mimeType: cleanMime,
      storageKey,
      byteSize: binaryBuffer.byteLength,
      durationMs: durationMs ?? null,
      clientTimestamp: new Date(clientTimestamp),
      serverTimestamp: serverNow,
      metadata: JSON.stringify(metadata ?? {}),
    });

    return {
      evidenceId: saved.record.id,
      sessionId,
      inserted: saved.inserted,
      byteSize: saved.record.byteSize,
      serverTimestamp: serverNow.toISOString(),
    };
  }

  /**
   * Retrieve raw evidence binary exclusively for authorized assessors.
   */
  async getReviewerEvidenceMedia(evidenceId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    fileName: string;
  }> {
    const record = await this.repo.findEvidenceById(evidenceId);
    if (!record) {
      throw new ServiceError(
        404,
        "EVIDENCE_NOT_FOUND",
        "Evidence record not found"
      );
    }

    const buffer = await this.blobStore.readBlob(record.storageKey);
    if (!buffer) {
      throw new ServiceError(
        404,
        "EVIDENCE_BLOB_MISSING",
        "Evidence media file not found in secure storage"
      );
    }

    return {
      buffer,
      mimeType: record.mimeType,
      fileName: record.storageKey.split("/").pop() ?? `${record.id}.bin`,
    };
  }

  /**
   * UC-04 / UC-05: Atomically finalize assessment submission with authoritative deadline & idempotency protection.
   */
  async submitSession(rawInput: unknown) {
    const parsed = validateSubmissionInput(rawInput);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "INVALID_SUBMISSION_PAYLOAD",
        parsed.error.issues[0]?.message || "Invalid submission payload",
        parsed.error.flatten().fieldErrors
      );
    }

    const {
      sessionId,
      sessionToken,
      submittedCode,
      language,
      submissionSource,
    } = parsed.data;

    const session = await this.repo.findSessionById(sessionId, false);
    if (!session) {
      throw new ServiceError(404, "SESSION_NOT_FOUND", "Assessment session not found");
    }

    if (!verifySessionToken(sessionToken, session.sessionTokenHash)) {
      throw new ServiceError(
        401,
        "INVALID_SESSION_TOKEN",
        "Unauthorized: invalid session token"
      );
    }

    if (session.status !== "IN_PROGRESS") {
      throw new ServiceError(
        409,
        "ALREADY_FINALIZED",
        `Assessment session has already been finalized with status ${session.status}`,
        {
          status: session.status,
          submittedAt: session.submittedAt?.toISOString() ?? null,
        }
      );
    }

    const now = this.clock();
    const deadline = evaluateSubmissionDeadline(session.expiresAt, now);

    // If beyond grace period, mark session EXPIRED if still IN_PROGRESS and return 410 Gone
    if (deadline.isHardExpired) {
      await this.repo.atomicFinalizeSession({
        sessionId,
        finalStatus: "EXPIRED",
        submittedCode: session.submittedCode ?? "",
        language: session.language,
        submittedAt: now,
        submissionSource: "SYSTEM_EXPIRATION",
      });

      throw new ServiceError(
        410,
        "SUBMISSION_DEADLINE_EXCEEDED",
        "Submission rejected: authoritative server deadline and grace period have expired"
      );
    }

    // Determine final status:
    // - If triggered by AUTO_EXPIRATION or arrived past expiresAt (within grace window), mark as EXPIRED
    //   per UC-04 ("Automatically submit the latest available code. Mark the session as expired.")
    // - Otherwise, if manual submission within standard 15-minute window, mark as SUBMITTED.
    const finalStatus: "SUBMITTED" | "EXPIRED" =
      submissionSource === "AUTO_EXPIRATION" || !deadline.isWithinStandardWindow
        ? "EXPIRED"
        : "SUBMITTED";

    const finalized = await this.repo.atomicFinalizeSession({
      sessionId,
      finalStatus,
      submittedCode,
      language,
      submittedAt: now,
      submissionSource:
        submissionSource === "AUTO_EXPIRATION"
          ? "AUTO_EXPIRATION"
          : submissionSource === "AUTO_VIOLATION"
          ? "AUTO_VIOLATION"
          : "MANUAL",
    });

    if (!finalized) {
      // Lost race against a concurrent submission request
      const latest = await this.repo.findSessionById(sessionId, false);
      throw new ServiceError(
        409,
        "ALREADY_FINALIZED",
        "Concurrent submission detected: session has already been finalized",
        {
          status: latest?.status ?? "SUBMITTED",
          submittedAt: latest?.submittedAt?.toISOString() ?? null,
        }
      );
    }

    return {
      sessionId,
      status: finalStatus,
      submittedAt: now.toISOString(),
      language,
      submissionSource,
    };
  }

  /**
   * Reviewer roster query: sweeps overdue sessions first and returns summary rows without exposing session tokens.
   */
  async listReviewerSessions(
    filter?: ListSessionsFilter
  ): Promise<ReviewerSessionSummary[]> {
    await this.sweepExpiredSessions();
    const sessions = await this.repo.listSessionsForReviewer(filter);
    const now = this.clock();

    const summaries = sessions.map((s) => {
      const endedAt =
        s.submittedAt ??
        (now.getTime() > s.expiresAt.getTime() ? s.expiresAt : now);
      const evidenceList = s.evidenceRecords ?? [];
      const analysis = analyzeIntegrityEvents(
        s.integrityEvents ?? [],
        {
          startedAt: s.startedAt,
          endedAt,
        },
        evidenceList
      );

      return {
        sessionId: s.id,
        candidateName: s.candidate?.name ?? "Unknown Candidate",
        candidateEmail: s.candidate?.email ?? "unknown@example.com",
        startedAt: s.startedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        submittedAt: s.submittedAt ? s.submittedAt.toISOString() : null,
        status: s.status,
        language: s.language,
        score: s.score,
        totalIntegrityEvents: analysis.summary.totalEvents,
        flaggedEventCount: analysis.summary.flags.length,
        evidenceCount: evidenceList.length,
        riskLevel: analysis.summary.risk.riskLevel,
        riskScore: analysis.summary.risk.riskScore,
        isHighRiskAlert: analysis.summary.risk.isHighRiskAlert,
        riskReasons: analysis.summary.risk.reasons,
      };
    });

    if (filter?.onlyHighRisk) {
      return summaries.filter((item) => item.isHighRiskAlert);
    }
    if (filter?.riskLevel) {
      return summaries.filter((item) => item.riskLevel === filter.riskLevel);
    }
    return summaries;
  }

  /**
   * UC-06: Detailed reviewer audit record with chronological timeline, flag summaries, and corrupt telemetry fallbacks.
   */
  async getReviewerSessionDetail(
    sessionId: string
  ): Promise<ReviewerSessionDetail> {
    await this.sweepExpiredSessions();

    const session = await this.repo.findSessionById(sessionId, true);
    if (!session) {
      throw new ServiceError(404, "SESSION_NOT_FOUND", "Assessment session not found");
    }

    const now = this.clock();
    const endedAt =
      session.submittedAt ??
      (now.getTime() > session.expiresAt.getTime() ? session.expiresAt : now);

    const evidenceRecords = session.evidenceRecords ?? [];
    const analysis = analyzeIntegrityEvents(
      session.integrityEvents ?? [],
      {
        startedAt: session.startedAt,
        endedAt,
      },
      evidenceRecords
    );

    const evidenceItems: ReviewerEvidenceItem[] = evidenceRecords.map((ev) => {
      let parsedMeta: Record<string, unknown> = {};
      try {
        const obj = JSON.parse(ev.metadata || "{}");
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsedMeta = obj as Record<string, unknown>;
        }
      } catch {
        parsedMeta = {};
      }

      return {
        id: ev.id,
        sessionId: ev.sessionId,
        violationType: ev.violationType,
        mediaType: ev.mediaType,
        mimeType: ev.mimeType,
        byteSize: ev.byteSize,
        durationMs: ev.durationMs,
        clientTimestamp: ev.clientTimestamp.toISOString(),
        serverTimestamp: ev.serverTimestamp.toISOString(),
        mediaUrl: `/api/reviewer/evidence/${ev.id}`,
        metadata: parsedMeta,
      };
    });

    return {
      sessionId: session.id,
      candidate: {
        id: session.candidate?.id ?? session.candidateId,
        name: session.candidate?.name ?? "Unknown Candidate",
        email: session.candidate?.email ?? "unknown@example.com",
      },
      consent: session.consentRecord
        ? {
            webcamConsent: session.consentRecord.webcamConsent,
            screenConsent: session.consentRecord.screenConsent,
            consentTimestamp:
              session.consentRecord.consentTimestamp.toISOString(),
          }
        : null,
      status: session.status,
      startedAt: session.startedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      submittedAt: session.submittedAt
        ? session.submittedAt.toISOString()
        : null,
      submissionSource: session.submissionSource,
      language: session.language,
      submittedCode: session.submittedCode,
      score: session.score,
      events: analysis.parsedEvents,
      evidence: evidenceItems,
      integritySummary: analysis.summary,
    };
  }
}
