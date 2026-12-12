import crypto from "crypto";
import type {
  AssessmentSessionEntity,
  CandidateEntity,
  ConsentRecordEntity,
  EvidenceRecordEntity,
  IntegrityEventEntity,
  SessionStatus,
  SupportedLanguage,
} from "@/types/assessment";
import type {
  CreateEvidenceRecordInput,
  CreateIntegrityEventRecord,
  CreateSessionRecordInput,
  FinalizeSubmissionParams,
  ISessionRepository,
  ListSessionsFilter,
} from "./interfaces";

export class InMemorySessionRepository implements ISessionRepository {
  private candidates = new Map<string, CandidateEntity>();
  private sessions = new Map<string, AssessmentSessionEntity>();
  private consents = new Map<string, ConsentRecordEntity>();
  private events = new Map<string, IntegrityEventEntity>();
  private evidence = new Map<string, EvidenceRecordEntity>();

  async createSessionWithConsent(
    input: CreateSessionRecordInput
  ): Promise<AssessmentSessionEntity> {
    const candidateId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const consentId = crypto.randomUUID();

    const candidate: CandidateEntity = {
      id: candidateId,
      name: input.candidateName,
      email: input.candidateEmail,
      createdAt: input.startedAt,
    };

    const consent: ConsentRecordEntity = {
      id: consentId,
      sessionId,
      webcamConsent: input.webcamConsent,
      screenConsent: input.screenConsent,
      consentTimestamp: input.startedAt,
    };

    const session: AssessmentSessionEntity = {
      id: sessionId,
      candidateId,
      sessionTokenHash: input.sessionTokenHash,
      status: "IN_PROGRESS",
      startedAt: input.startedAt,
      expiresAt: input.expiresAt,
      submittedAt: null,
      language: input.defaultLanguage ?? "python",
      submittedCode: input.initialCode ?? null,
      score: null,
      submissionSource: null,
      createdAt: input.startedAt,
      updatedAt: input.startedAt,
    };

    this.candidates.set(candidateId, candidate);
    this.consents.set(sessionId, consent);
    this.sessions.set(sessionId, session);

    return {
      ...session,
      candidate,
      consentRecord: consent,
      integrityEvents: [],
      evidenceRecords: [],
    };
  }

  async findSessionById(
    sessionId: string,
    includeDetails = false
  ): Promise<AssessmentSessionEntity | null> {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    if (!includeDetails) {
      return { ...session };
    }

    const candidate = this.candidates.get(session.candidateId);
    const consentRecord = this.consents.get(sessionId) ?? null;
    const integrityEvents = Array.from(this.events.values())
      .filter((e) => e.sessionId === sessionId)
      .sort(
        (a, b) => a.clientTimestamp.getTime() - b.clientTimestamp.getTime()
      );
    const evidenceRecords = Array.from(this.evidence.values())
      .filter((ev) => ev.sessionId === sessionId)
      .sort(
        (a, b) => a.clientTimestamp.getTime() - b.clientTimestamp.getTime()
      );

    return {
      ...session,
      candidate,
      consentRecord,
      integrityEvents,
      evidenceRecords,
    };
  }

  async atomicFinalizeSession(
    params: FinalizeSubmissionParams
  ): Promise<boolean> {
    const session = this.sessions.get(params.sessionId);
    if (!session || session.status !== "IN_PROGRESS") {
      return false;
    }

    session.status = params.finalStatus;
    session.submittedCode = params.submittedCode;
    session.language = params.language;
    session.submittedAt = params.submittedAt;
    session.submissionSource = params.submissionSource;
    session.updatedAt = params.submittedAt;
    return true;
  }

  async expireOverdueSessions(cutoffTime: Date): Promise<number> {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (
        session.status === "IN_PROGRESS" &&
        session.expiresAt.getTime() < cutoffTime.getTime()
      ) {
        session.status = "EXPIRED";
        session.submissionSource = "SYSTEM_EXPIRATION";
        session.updatedAt = new Date();
        count++;
      }
    }
    return count;
  }

  async insertTelemetryEvents(
    events: CreateIntegrityEventRecord[]
  ): Promise<{ inserted: number; duplicatesSkipped: number }> {
    let inserted = 0;
    let duplicatesSkipped = 0;

    for (const ev of events) {
      if (this.events.has(ev.id)) {
        duplicatesSkipped++;
        continue;
      }
      this.events.set(ev.id, {
        ...ev,
        createdAt: ev.serverTimestamp,
      });
      inserted++;
    }

    return { inserted, duplicatesSkipped };
  }

  async insertEvidenceRecord(
    record: CreateEvidenceRecordInput
  ): Promise<{ inserted: boolean; record: EvidenceRecordEntity }> {
    const existing = this.evidence.get(record.id);
    if (existing) {
      return { inserted: false, record: existing };
    }

    const created: EvidenceRecordEntity = {
      ...record,
      createdAt: record.serverTimestamp,
    };
    this.evidence.set(record.id, created);
    return { inserted: true, record: created };
  }

  async findEvidenceById(
    evidenceId: string
  ): Promise<EvidenceRecordEntity | null> {
    return this.evidence.get(evidenceId) ?? null;
  }

  async saveDraftCode(
    sessionId: string,
    code: string,
    language: SupportedLanguage
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session && session.status === "IN_PROGRESS") {
      session.submittedCode = code;
      session.language = language;
      session.updatedAt = new Date();
    }
  }

  async listSessionsForReviewer(
    filter?: ListSessionsFilter
  ): Promise<AssessmentSessionEntity[]> {
    let list = Array.from(this.sessions.values()).map((session) => ({
      ...session,
      candidate: this.candidates.get(session.candidateId),
      consentRecord: this.consents.get(session.id) ?? null,
      integrityEvents: Array.from(this.events.values()).filter(
        (e) => e.sessionId === session.id
      ),
      evidenceRecords: Array.from(this.evidence.values()).filter(
        (ev) => ev.sessionId === session.id
      ),
    }));

    if (filter?.status) {
      list = list.filter((s) => s.status === (filter.status as SessionStatus));
    }

    if (filter?.search) {
      const q = filter.search.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.candidate?.name.toLowerCase().includes(q) ||
          s.candidate?.email.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
      );
    }

    const dir = filter?.sortOrder === "asc" ? 1 : -1;
    list.sort(
      (a, b) => (a.startedAt.getTime() - b.startedAt.getTime()) * dir
    );

    return list;
  }

  injectRawEvent(raw: IntegrityEventEntity) {
    this.events.set(raw.id, raw);
  }
}
