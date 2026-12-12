export type SessionStatus = "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";

export type SupportedLanguage = "python" | "javascript" | "java";

export type IntegrityEventType =
  | "integrity_blur"
  | "integrity_focus"
  | "clipboard_paste"
  | "snapshot";

export type SubmissionSource =
  | "MANUAL"
  | "AUTO_EXPIRATION"
  | "AUTO_VIOLATION"
  | "SYSTEM_EXPIRATION";

export interface CandidateEntity {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

export interface ConsentRecordEntity {
  id: string;
  sessionId: string;
  webcamConsent: boolean;
  screenConsent: boolean;
  consentTimestamp: Date;
}

export interface IntegrityEventEntity {
  id: string;
  sessionId: string;
  eventType: IntegrityEventType;
  clientTimestamp: Date;
  serverTimestamp: Date;
  metadata: string; // JSON string
  createdAt: Date;
}

export interface AssessmentSessionEntity {
  id: string;
  candidateId: string;
  sessionTokenHash: string;
  status: SessionStatus;
  startedAt: Date;
  expiresAt: Date;
  submittedAt: Date | null;
  language: SupportedLanguage;
  submittedCode: string | null;
  score: number | null;
  submissionSource: SubmissionSource | null;
  createdAt: Date;
  updatedAt: Date;
  candidate?: CandidateEntity;
  consentRecord?: ConsentRecordEntity | null;
  integrityEvents?: IntegrityEventEntity[];
}

export interface StartSessionInput {
  name: string;
  email: string;
  webcamConsent: boolean;
  screenConsent: boolean;
}

export interface StartSessionResponse {
  sessionId: string;
  sessionToken: string;
  startedAt: string;
  expiresAt: string;
  durationSeconds: number;
  status: SessionStatus;
}

export interface TelemetryEventPayload {
  id: string;
  eventType: IntegrityEventType;
  clientTimestamp: string;
  metadata?: Record<string, unknown>;
}

export interface BatchTelemetryInput {
  sessionId: string;
  sessionToken: string;
  events: TelemetryEventPayload[];
}

export interface SubmitSessionInput {
  sessionId: string;
  sessionToken: string;
  submittedCode: string;
  language: SupportedLanguage;
  submissionSource?: "MANUAL" | "AUTO_EXPIRATION" | "AUTO_VIOLATION";
  metadata?: Record<string, unknown>;
}

export interface IntegrityFlag {
  code:
    | "EXCESSIVE_TAB_SWITCHES"
    | "LARGE_CLIPBOARD_PASTE"
    | "MISSING_HEARTBEATS"
    | "SUSPICIOUS_SEQUENCE"
    | "CORRUPT_METADATA";
  severity: "LOW" | "MEDIUM" | "HIGH";
  title: string;
  description: string;
  relatedEventIds: string[];
}

export interface IntegritySummary {
  totalEvents: number;
  totalBlurEvents: number;
  totalFocusEvents: number;
  totalPasteEvents: number;
  totalSnapshotEvents: number;
  flaggedEventCount: number;
  flags: IntegrityFlag[];
  hasCorruptTelemetry: boolean;
  hasMissingTelemetryWarning: boolean;
  corruptEventIds: string[];
}

export interface ReviewerSessionSummary {
  sessionId: string;
  candidateName: string;
  candidateEmail: string;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  status: SessionStatus;
  language: SupportedLanguage;
  score: number | null;
  totalIntegrityEvents: number;
  flaggedEventCount: number;
}

export interface ParsedIntegrityEvent {
  id: string;
  sessionId: string;
  eventType: IntegrityEventType | string;
  clientTimestamp: string;
  serverTimestamp: string;
  metadata: Record<string, unknown> | null;
  isCorrupt: boolean;
  isFlagged: boolean;
  flagReasons: string[];
}

export interface ReviewerSessionDetail {
  sessionId: string;
  candidate: {
    id: string;
    name: string;
    email: string;
  };
  consent: {
    webcamConsent: boolean;
    screenConsent: boolean;
    consentTimestamp: string;
  } | null;
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  submissionSource: SubmissionSource | null;
  language: SupportedLanguage;
  submittedCode: string | null;
  score: number | null;
  events: ParsedIntegrityEvent[];
  integritySummary: IntegritySummary;
}
