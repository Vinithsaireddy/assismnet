import type {
  AssessmentSessionEntity,
  IntegrityEventEntity,
  IntegrityEventType,
  SessionStatus,
  SubmissionSource,
  SupportedLanguage,
} from "@/types/assessment";

export interface CreateSessionRecordInput {
  candidateName: string;
  candidateEmail: string;
  sessionTokenHash: string;
  startedAt: Date;
  expiresAt: Date;
  webcamConsent: boolean;
  screenConsent: boolean;
  defaultLanguage?: SupportedLanguage;
  initialCode?: string;
}

export interface CreateIntegrityEventRecord {
  id: string;
  sessionId: string;
  eventType: IntegrityEventType;
  clientTimestamp: Date;
  serverTimestamp: Date;
  metadata: string;
}

export interface FinalizeSubmissionParams {
  sessionId: string;
  finalStatus: "SUBMITTED" | "EXPIRED";
  submittedCode: string;
  language: SupportedLanguage;
  submittedAt: Date;
  submissionSource: SubmissionSource;
}

export interface ListSessionsFilter {
  search?: string;
  status?: SessionStatus;
  sortOrder?: "asc" | "desc";
}

export interface ISessionRepository {
  createSessionWithConsent(
    input: CreateSessionRecordInput
  ): Promise<AssessmentSessionEntity>;

  findSessionById(
    sessionId: string,
    includeDetails?: boolean
  ): Promise<AssessmentSessionEntity | null>;

  /**
   * Atomically transitions a session from IN_PROGRESS to SUBMITTED or EXPIRED.
   * Returns true if this call finalized the session, or false if the session was already finalized concurrently.
   */
  atomicFinalizeSession(params: FinalizeSubmissionParams): Promise<boolean>;

  /**
   * Transitions all overdue IN_PROGRESS sessions whose expiresAt + graceBuffer < now to EXPIRED.
   */
  expireOverdueSessions(cutoffTime: Date): Promise<number>;

  /**
   * Inserts telemetry events while ignoring duplicate event IDs (idempotent deduplication).
   * Returns count of newly inserted events and count of skipped duplicates.
   */
  insertTelemetryEvents(
    events: CreateIntegrityEventRecord[]
  ): Promise<{ inserted: number; duplicatesSkipped: number }>;

  /**
   * Updates draft code/language optionally during active session if needed, without changing status.
   */
  saveDraftCode(
    sessionId: string,
    code: string,
    language: SupportedLanguage
  ): Promise<void>;

  listSessionsForReviewer(
    filter?: ListSessionsFilter
  ): Promise<AssessmentSessionEntity[]>;
}
