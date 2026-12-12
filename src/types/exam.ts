import type { ProctoringConfig } from "@/config/proctoring";

export type QuestionType =
  | "MCQ_SINGLE"
  | "MCQ_MULTI"
  | "DESCRIPTIVE"
  | "CODING";

export type ExamStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type UserRole = "admin" | "recruiter";
export type Difficulty = "EASY" | "MEDIUM" | "HARD";
export type PassingType = "PERCENT" | "MARKS";
export type CodingLanguage = "python" | "javascript" | "java";

export interface McqOption {
  id: string;
  text: string;
  isCorrect: boolean;
}

export interface McqSingleConfig {
  options: McqOption[];
}
export interface McqMultiConfig {
  options: McqOption[];
  scoring: "ALL_OR_NOTHING" | "PARTIAL";
}
export interface DescriptiveConfig {
  rubric: string;
  maxWords: number | null;
}
export interface CodingTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  visible: boolean;
  marks: number;
}
export interface CodingConfig {
  languages: CodingLanguage[];
  testCases: CodingTestCase[];
  timeLimitMs: number;
  memoryLimitMb: number;
  starterCode: Partial<Record<CodingLanguage, string>>;
}
export type QuestionConfig =
  | McqSingleConfig
  | McqMultiConfig
  | DescriptiveConfig
  | CodingConfig;

export interface ExamRecord {
  id: string;
  title: string;
  description: string;
  instructions: string;
  durationMinutes: number;
  startsAt: string | null;
  endsAt: string | null;
  passingType: PassingType;
  passingValue: number;
  negativeMarking: boolean;
  negativeMarkFraction: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  proctoring: ProctoringConfig;
  status: ExamStatus;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionRecord {
  id: string;
  examId: string;
  position: number;
  type: QuestionType;
  prompt: string;
  marks: number;
  difficulty: Difficulty;
  tags: string[];
  explanation: string | null;
  config: QuestionConfig;
  createdAt: string;
  updatedAt: string;
}

export type GradeState =
  | "AUTO_GRADED"
  | "UNANSWERED"
  | "NEEDS_MANUAL"
  | "PENDING_SANDBOX"
  | "MANUALLY_GRADED";

export interface AnswerRecord {
  id: string;
  sessionId: string;
  questionId: string;
  response: unknown;
  updatedAt: string;
  awardedMarks: number | null;
  gradeState: GradeState | null;
  gradedBy: string | null;
  gradingNote: string | null;
  gradedAt: string | null;
}

export interface AttemptMeta {
  sessionId: string;
  examId: string;
  shuffleSeed: string;
  gradingStatus: "PENDING_REVIEW" | "GRADED" | null;
  totalScore: number | null;
  maxScore: number | null;
  passed: boolean | null;
  cameraCheck: Record<string, unknown> | null;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  active: boolean;
  createdAt: string;
}

export interface Actor {
  id: string;
  role: UserRole;
  email: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}
