export type SessionStatus = "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";

export type SupportedLanguage = "python" | "javascript" | "java";

export type IntegrityEventType =
  | "integrity_blur"
  | "integrity_focus"
  | "clipboard_paste"
  | "snapshot"
  | "phone_detected"
  | "face_missing"
  | "multiple_faces"
  | "camera_obstructed"
  | "multiple_tabs_detected"
  | "prolonged_tab_away";

export type ViolationType =
  | "PHONE_DETECTED"
  | "MULTIPLE_TAB_SWITCH"
  | "PROLONGED_TAB_SWITCH_RECORDING"
  | "PROLONGED_TAB_RETURN_SNAPSHOT"
  | "FACE_MISSING"
  | "MULTIPLE_FACES"
  | "CAMERA_OBSTRUCTED";

export type EvidenceMediaType = "SNAPSHOT" | "SCREEN_RECORDING";

export type RiskLevel = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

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

export interface EvidenceRecordEntity {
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
  evidenceRecords?: EvidenceRecordEntity[];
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

export interface UploadEvidenceInput {
  id: string;
  sessionId: string;
  sessionToken: string;
  violationType: ViolationType;
  mediaType: EvidenceMediaType;
  mimeType: string;
  base64Data: string; // raw base64 or data URL
  durationMs?: number | null;
  clientTimestamp: string;
  metadata?: Record<string, unknown>;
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
    | "CORRUPT_METADATA"
    | "PHONE_DETECTED_FLAG"
    | "FACE_VIOLATION_FLAG"
    | "CAMERA_OBSTRUCTED_FLAG"
    | "PROLONGED_TAB_ABSENCE_FLAG"
    | "REPEATED_SUSPICIOUS_ACTIVITY";
  severity: "LOW" | "MEDIUM" | "HIGH";
  title: string;
  description: string;
  relatedEventIds: string[];
}

export interface RiskAssessment {
  riskLevel: RiskLevel;
  riskScore: number;
  isHighRiskAlert: boolean;
  reasons: string[];
}

export interface IntegritySummary {
  totalEvents: number;
  totalBlurEvents: number;
  totalFocusEvents: number;
  totalPasteEvents: number;
  totalSnapshotEvents: number;
  totalPhoneViolations: number;
  totalFaceViolations: number;
  totalCameraObstructions: number;
  totalProlongedTabAbsences: number;
  totalEvidenceCount: number;
  totalSnapshotEvidenceCount: number;
  totalRecordingEvidenceCount: number;
  flaggedEventCount: number;
  flags: IntegrityFlag[];
  risk: RiskAssessment;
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
  evidenceCount: number;
  riskLevel: RiskLevel;
  riskScore: number;
  isHighRiskAlert: boolean;
  riskReasons: string[];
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

export interface ReviewerEvidenceItem {
  id: string;
  sessionId: string;
  violationType: ViolationType;
  mediaType: EvidenceMediaType;
  mimeType: string;
  byteSize: number;
  durationMs: number | null;
  clientTimestamp: string;
  serverTimestamp: string;
  mediaUrl: string;
  metadata: Record<string, unknown>;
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
  evidence: ReviewerEvidenceItem[];
  integritySummary: IntegritySummary;
}
