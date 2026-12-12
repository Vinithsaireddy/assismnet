import crypto from "crypto";
import type { DatabaseSync } from "node:sqlite";
import { proctoringConfigSchema } from "@/config/proctoring";
import type {
  AnswerRecord,
  AttemptMeta,
  ExamRecord,
  GradeState,
  QuestionConfig,
  QuestionRecord,
} from "@/types/exam";

type Row = Record<string, unknown>;

function parseJson<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

function mapExam(r: Row): ExamRecord {
  return {
    id: String(r.id),
    title: String(r.title),
    description: String(r.description ?? ""),
    instructions: String(r.instructions ?? ""),
    durationMinutes: Number(r.durationMinutes),
    startsAt: (r.startsAt as string | null) ?? null,
    endsAt: (r.endsAt as string | null) ?? null,
    passingType: r.passingType as ExamRecord["passingType"],
    passingValue: Number(r.passingValue),
    negativeMarking: Boolean(r.negativeMarking),
    negativeMarkFraction: Number(r.negativeMarkFraction),
    shuffleQuestions: Boolean(r.shuffleQuestions),
    shuffleOptions: Boolean(r.shuffleOptions),
    proctoring: proctoringConfigSchema.parse(parseJson(r.proctoring, {})),
    status: r.status as ExamRecord["status"],
    version: Number(r.version),
    createdBy: String(r.createdBy),
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  };
}

function mapQuestion(r: Row): QuestionRecord {
  return {
    id: String(r.id),
    examId: String(r.examId),
    position: Number(r.position),
    type: r.type as QuestionRecord["type"],
    prompt: String(r.prompt),
    marks: Number(r.marks),
    difficulty: r.difficulty as QuestionRecord["difficulty"],
    tags: parseJson<string[]>(r.tags, []),
    explanation: (r.explanation as string | null) ?? null,
    config: parseJson<QuestionConfig>(r.config, {} as QuestionConfig),
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  };
}

function mapAnswer(r: Row): AnswerRecord {
  return {
    id: String(r.id),
    sessionId: String(r.sessionId),
    questionId: String(r.questionId),
    response: parseJson<unknown>(r.response, null),
    updatedAt: String(r.updatedAt),
    awardedMarks: r.awardedMarks === null ? null : Number(r.awardedMarks),
    gradeState: (r.gradeState as GradeState | null) ?? null,
    gradedBy: (r.gradedBy as string | null) ?? null,
    gradingNote: (r.gradingNote as string | null) ?? null,
    gradedAt: (r.gradedAt as string | null) ?? null,
  };
}

/** Exam, question, answer and attempt-metadata persistence (SQLite). */
export class ExamRepository {
  constructor(readonly db: DatabaseSync) {}

  // ---- Exams ----
  insertExam(e: ExamRecord): void {
    this.db
      .prepare(
        `INSERT INTO "Exam" (
           "id","title","description","instructions","durationMinutes","startsAt","endsAt",
           "passingType","passingValue","negativeMarking","negativeMarkFraction",
           "shuffleQuestions","shuffleOptions","proctoring","status","version",
           "createdBy","createdAt","updatedAt"
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        e.id, e.title, e.description, e.instructions, e.durationMinutes,
        e.startsAt, e.endsAt, e.passingType, e.passingValue,
        e.negativeMarking ? 1 : 0, e.negativeMarkFraction,
        e.shuffleQuestions ? 1 : 0, e.shuffleOptions ? 1 : 0,
        JSON.stringify(e.proctoring), e.status, e.version,
        e.createdBy, e.createdAt, e.updatedAt
      );
  }

  updateExam(e: ExamRecord): void {
    this.db
      .prepare(
        `UPDATE "Exam" SET "title"=?,"description"=?,"instructions"=?,"durationMinutes"=?,
           "startsAt"=?,"endsAt"=?,"passingType"=?,"passingValue"=?,"negativeMarking"=?,
           "negativeMarkFraction"=?,"shuffleQuestions"=?,"shuffleOptions"=?,"proctoring"=?,
           "status"=?,"version"=?,"updatedAt"=? WHERE "id"=?`
      )
      .run(
        e.title, e.description, e.instructions, e.durationMinutes,
        e.startsAt, e.endsAt, e.passingType, e.passingValue,
        e.negativeMarking ? 1 : 0, e.negativeMarkFraction,
        e.shuffleQuestions ? 1 : 0, e.shuffleOptions ? 1 : 0,
        JSON.stringify(e.proctoring), e.status, e.version, e.updatedAt, e.id
      );
  }

  getExam(id: string): ExamRecord | null {
    const r = this.db.prepare(`SELECT * FROM "Exam" WHERE "id"=?`).get(id) as
      | Row
      | undefined;
    return r ? mapExam(r) : null;
  }

  listExams(createdBy?: string): ExamRecord[] {
    const rows = (
      createdBy
        ? this.db
            .prepare(`SELECT * FROM "Exam" WHERE "createdBy"=? ORDER BY "createdAt" DESC`)
            .all(createdBy)
        : this.db.prepare(`SELECT * FROM "Exam" ORDER BY "createdAt" DESC`).all()
    ) as Row[];
    return rows.map(mapExam);
  }

  deleteExam(id: string): void {
    this.db.prepare(`DELETE FROM "Exam" WHERE "id"=?`).run(id);
  }

  countAttempts(examId: string): number {
    const r = this.db
      .prepare(`SELECT COUNT(*) AS c FROM "AssessmentSession" WHERE "examId"=?`)
      .get(examId) as Row;
    return Number(r.c);
  }

  // ---- Questions ----
  nextPosition(examId: string): number {
    const r = this.db
      .prepare(`SELECT COALESCE(MAX("position"),0)+1 AS p FROM "Question" WHERE "examId"=?`)
      .get(examId) as Row;
    return Number(r.p);
  }

  insertQuestion(q: QuestionRecord): void {
    this.db
      .prepare(
        `INSERT INTO "Question" ("id","examId","position","type","prompt","marks","difficulty",
           "tags","explanation","config","createdAt","updatedAt") VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        q.id, q.examId, q.position, q.type, q.prompt, q.marks, q.difficulty,
        JSON.stringify(q.tags), q.explanation, JSON.stringify(q.config),
        q.createdAt, q.updatedAt
      );
  }

  updateQuestion(q: QuestionRecord): void {
    this.db
      .prepare(
        `UPDATE "Question" SET "type"=?,"prompt"=?,"marks"=?,"difficulty"=?,"tags"=?,
           "explanation"=?,"config"=?,"updatedAt"=? WHERE "id"=?`
      )
      .run(
        q.type, q.prompt, q.marks, q.difficulty, JSON.stringify(q.tags),
        q.explanation, JSON.stringify(q.config), q.updatedAt, q.id
      );
  }

  getQuestion(id: string): QuestionRecord | null {
    const r = this.db.prepare(`SELECT * FROM "Question" WHERE "id"=?`).get(id) as
      | Row
      | undefined;
    return r ? mapQuestion(r) : null;
  }

  listQuestions(examId: string): QuestionRecord[] {
    return (
      this.db
        .prepare(`SELECT * FROM "Question" WHERE "examId"=? ORDER BY "position" ASC`)
        .all(examId) as Row[]
    ).map(mapQuestion);
  }

  deleteQuestion(id: string): void {
    this.db.prepare(`DELETE FROM "Question" WHERE "id"=?`).run(id);
  }

  // ---- Attempts (extra columns on AssessmentSession) ----
  attachExam(
    sessionId: string,
    examId: string,
    shuffleSeed: string,
    cameraCheck: unknown
  ): void {
    this.db
      .prepare(
        `UPDATE "AssessmentSession" SET "examId"=?,"shuffleSeed"=?,"cameraCheck"=? WHERE "id"=?`
      )
      .run(examId, shuffleSeed, cameraCheck ? JSON.stringify(cameraCheck) : null, sessionId);
  }

  getAttemptMeta(sessionId: string): AttemptMeta | null {
    const r = this.db
      .prepare(
        `SELECT "id","examId","shuffleSeed","gradingStatus","totalScore","maxScore","passed","cameraCheck"
         FROM "AssessmentSession" WHERE "id"=? AND "examId" IS NOT NULL`
      )
      .get(sessionId) as Row | undefined;
    if (!r) return null;
    return {
      sessionId: String(r.id),
      examId: String(r.examId),
      shuffleSeed: String(r.shuffleSeed ?? r.id),
      gradingStatus: (r.gradingStatus as AttemptMeta["gradingStatus"]) ?? null,
      totalScore: r.totalScore === null ? null : Number(r.totalScore),
      maxScore: r.maxScore === null ? null : Number(r.maxScore),
      passed: r.passed === null ? null : Boolean(r.passed),
      cameraCheck: r.cameraCheck ? parseJson(r.cameraCheck, null) : null,
    };
  }

  listAttemptSessionIds(examId: string): string[] {
    return (
      this.db
        .prepare(`SELECT "id" FROM "AssessmentSession" WHERE "examId"=?`)
        .all(examId) as Row[]
    ).map((r) => String(r.id));
  }

  findAttemptByEmail(examId: string, email: string): string | null {
    const r = this.db
      .prepare(
        `SELECT s."id" FROM "AssessmentSession" s JOIN "Candidate" c ON c."id"=s."candidateId"
         WHERE s."examId"=? AND LOWER(c."email")=LOWER(?) LIMIT 1`
      )
      .get(examId, email) as Row | undefined;
    return r ? String(r.id) : null;
  }

  listUngradedFinalized(examId: string): string[] {
    return (
      this.db
        .prepare(
          `SELECT "id" FROM "AssessmentSession"
           WHERE "examId"=? AND "status"!='IN_PROGRESS' AND "gradingStatus" IS NULL`
        )
        .all(examId) as Row[]
    ).map((r) => String(r.id));
  }

  setResult(
    sessionId: string,
    r: {
      totalScore: number;
      maxScore: number;
      passed: boolean | null;
      gradingStatus: "GRADED" | "PENDING_REVIEW";
    }
  ): void {
    this.db
      .prepare(
        `UPDATE "AssessmentSession" SET "totalScore"=?,"maxScore"=?,"passed"=?,"gradingStatus"=? WHERE "id"=?`
      )
      .run(
        r.totalScore,
        r.maxScore,
        r.passed === null ? null : r.passed ? 1 : 0,
        r.gradingStatus,
        sessionId
      );
  }

  // ---- Answers ----
  upsertAnswer(sessionId: string, questionId: string, response: unknown, nowIso: string): void {
    this.db
      .prepare(
        `INSERT INTO "Answer" ("id","sessionId","questionId","response","updatedAt")
         VALUES (?,?,?,?,?)
         ON CONFLICT("sessionId","questionId") DO UPDATE SET
           "response"=excluded."response","updatedAt"=excluded."updatedAt"`
      )
      .run(crypto.randomUUID(), sessionId, questionId, JSON.stringify(response), nowIso);
  }

  getAnswers(sessionId: string): AnswerRecord[] {
    return (
      this.db
        .prepare(`SELECT * FROM "Answer" WHERE "sessionId"=?`)
        .all(sessionId) as Row[]
    ).map(mapAnswer);
  }

  saveAutoGrade(
    sessionId: string,
    questionId: string,
    awarded: number | null,
    state: GradeState,
    nowIso: string,
    note?: string | null
  ): void {
    this.db
      .prepare(
        `INSERT INTO "Answer" ("id","sessionId","questionId","response","updatedAt","awardedMarks","gradeState","gradingNote","gradedAt")
         VALUES (?,?,?,'null',?,?,?,?,?)
         ON CONFLICT("sessionId","questionId") DO UPDATE SET
           "awardedMarks"=excluded."awardedMarks","gradeState"=excluded."gradeState","gradingNote"=COALESCE(excluded."gradingNote","Answer"."gradingNote"),"gradedAt"=excluded."gradedAt"
         WHERE "Answer"."gradedBy" IS NULL`
      )
      .run(crypto.randomUUID(), sessionId, questionId, nowIso, awarded, state, note ?? null, nowIso);
  }

  saveManualGrade(
    sessionId: string,
    questionId: string,
    awarded: number,
    note: string | null,
    gradedBy: string,
    nowIso: string
  ): void {
    this.db
      .prepare(
        `UPDATE "Answer" SET "awardedMarks"=?,"gradeState"='MANUALLY_GRADED',"gradedBy"=?,
           "gradingNote"=?,"gradedAt"=? WHERE "sessionId"=? AND "questionId"=?`
      )
      .run(awarded, gradedBy, note, nowIso, sessionId, questionId);
  }
}
