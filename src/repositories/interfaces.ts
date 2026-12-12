import type {
  AssessmentSessionEntity,
  EvidenceMediaType,
  EvidenceRecordEntity,
  IntegrityEventType,
  RiskLevel,
  SessionStatus,
  SubmissionSource,
  SupportedLanguage,
  ViolationType,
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

export interface CreateEvidenceRecordInput {
  id: string;
  sessionId: string;
  violationType: ViolationType;
  mediaType: EvidenceMediaType;
  mimeType: string;
  storageKey: string;
  byteSize: number;
  durationMs: number | null;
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
  riskLevel?: RiskLevel;
  onlyHighRisk?: boolean;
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

  atomicFinalizeSession(params: FinalizeSubmissionParams): Promise<boolean>;

  expireOverdueSessions(cutoffTime: Date): Promise<number>;

  insertTelemetryEvents(
    events: CreateIntegrityEventRecord[]
  ): Promise<{ inserted: number; duplicatesSkipped: number }>;

  insertEvidenceRecord(
    record: CreateEvidenceRecordInput
  ): Promise<{ inserted: boolean; record: EvidenceRecordEntity }>;

  findEvidenceById(evidenceId: string): Promise<EvidenceRecordEntity | null>;

  saveDraftCode(
    sessionId: string,
    code: string,
    language: SupportedLanguage
  ): Promise<void>;

  listSessionsForReviewer(
    filter?: ListSessionsFilter
  ): Promise<AssessmentSessionEntity[]>;
}
