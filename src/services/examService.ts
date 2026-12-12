import {STANDARD_EXAM_ID} from "@/config/standardExam";
import {ASSESSMENT_PROBLEM} from "@/lib/problem";
import {analyze} from "./vision";
import crypto from "crypto";
import { Monitor, prepareEvent } from "@/repositories/monitor";
import {
  generateSessionToken,
  hashSessionToken,
  verifySessionToken,
} from "@/lib/auth/token";
import {
  answerResponseSchemas,
  examInputSchema,
  saveAnswersSchema,
  startAttemptSchema,
  validateQuestionInput,
  type ExamInput,
} from "@/lib/exams/schemas";
import {
  computeAttemptResult,
  csvCell,
  gradeQuestion,
  seededShuffle,
} from "@/lib/exams/grading";
import { evaluateSubmissionDeadline } from "@/lib/timer/deadline";
import { executeCodingTestCases } from "@/lib/sandbox/runner";
import type { ISessionRepository } from "@/repositories/interfaces";
import type { ExamRepository } from "@/repositories/examRepository";
import type { AccessService } from "@/services/accessService";
import { ServiceError } from "@/services/assessmentService";
import type { SessionStatus, SubmissionSource } from "@/types/assessment";
import type {
  Actor,
  AnswerRecord,
  ExamRecord,
  McqMultiConfig,
  McqSingleConfig,
  QuestionRecord,
  CodingConfig,
  DescriptiveConfig,
} from "@/types/exam";

// Fields that cannot change once a published exam has attempts (changing them would make
// attempts incomparable). Clone the exam to create a new version instead.
const LOCKED_FIELDS_WITH_ATTEMPTS = [
  "durationMinutes",
  "startsAt",
  "passingType",
  "passingValue",
  "negativeMarking",
  "negativeMarkFraction",
  "shuffleQuestions",
  "shuffleOptions",
  "proctoring",
] as const;

export type AttemptSubmitSource = "MANUAL" | "AUTO_EXPIRATION" | "AUTO_VIOLATION";

export interface AttemptRow {
  sessionId: string;
  candidateName: string;
  candidateEmail: string;
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  timeLeftSeconds: number | null;
  totalScore: number | null;
  maxScore: number | null;
  percent: number | null;
  result: "PASS" | "FAIL" | "PENDING" | "IN_PROGRESS";
  gradingStatus: "GRADED" | "PENDING_REVIEW" | null;
  riskLevel: string;
  riskScore: number;
  isHighRiskAlert: boolean;
  evidenceCount: number;
  tabSwitchCount: number;
}

export interface AttemptQuery {
  status?: SessionStatus;
  search?: string;
  result?: "PASS" | "FAIL" | "PENDING";
  sortBy?: "startedAt" | "score" | "risk" | "status";
  order?: "asc" | "desc";
}

function sanitizeQuestionForCandidate(
  q: QuestionRecord,
  shuffleOptions: boolean,
  seed: string
) {
  const base = {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    marks: q.marks,
    difficulty: q.difficulty,
    tags: q.tags,
  };
  if (q.type === "MCQ_SINGLE" || q.type === "MCQ_MULTI") {
    const cfg = q.config as McqSingleConfig | McqMultiConfig;
    let options = cfg.options.map((o) => ({ id: o.id, text: o.text }));
    if (shuffleOptions) options = seededShuffle(options, `${seed}:${q.id}`);
    return { ...base, options };
  }
  if (q.type === "DESCRIPTIVE") {
    const cfg = q.config as DescriptiveConfig;
    return { ...base, maxWords: cfg.maxWords };
  }
  const cfg = q.config as CodingConfig;
  return {
    ...base,
    languages: cfg.languages,
    starterCode: cfg.starterCode,
    timeLimitMs: cfg.timeLimitMs,
    memoryLimitMb: cfg.memoryLimitMb,
    // Hidden test cases are never sent to candidates.
    visibleTestCases: cfg.testCases
      .filter((t) => t.visible)
      .map((t) => ({ id: t.id, input: t.input, expectedOutput: t.expectedOutput })),
  };
}

export class ExamService {
  constructor(
    private readonly exams: ExamRepository,
    private readonly sessions: ISessionRepository,
    private readonly access: AccessService,
    private readonly clock: () => Date = () => new Date()
  ) {}

  // ------------------------------------------------------------------ helpers
  private now(): string {
    return this.clock().toISOString();
  }

  ensureStandardExam() {
    const id=STANDARD_EXAM_ID;
    if(this.exams.getExam(id))return id;
    const problem=ASSESSMENT_PROBLEM;
    const now=this.now();
    const db=this.exams.db;
    db.exec("BEGIN IMMEDIATE");
    try {
      if(!this.exams.getExam(id)){
        this.exams.insertExam({
          ...this.parseExam({
            title:problem.title,description:"Standard coding assessment",
            instructions:"Solve the coding problem in Python, JavaScript or Java. A reviewer grades your submission.",
            durationMinutes:problem.timeLimitMinutes,passingType:"PERCENT",passingValue:60,
            proctoring:{fullscreenRequired:true,screenShareRequired:true,tabSwitch:{enabled:true,maxViolations:4,autoSubmit:true}}
          }),
          id,status:"PUBLISHED",createdBy:"system",version:1,createdAt:now,updatedAt:now
        });
        this.exams.insertQuestion({
          id:crypto.randomUUID(),examId:id,position:1,type:"CODING",difficulty:"MEDIUM",
          prompt:[problem.problemStatement,problem.inputFormat,problem.outputFormat,...problem.constraints,problem.explanation].join("\n\n"),
          marks:100,tags:["coding"],explanation:null,createdAt:now,updatedAt:now,
          config:{languages:["python","javascript","java"],starterCode:problem.starterCode,
            timeLimitMs:2000,memoryLimitMb:256,testCases:[{id:"sample",input:problem.sampleInput,expectedOutput:problem.sampleOutput,visible:true,marks:100}]}
        });
      }
      db.exec("COMMIT");
      return id;
    }catch(e){db.exec("ROLLBACK");throw e}
  }

  // Normal exams have no individual recruiter owner. This exception only grants review access.
  private reviewExam(actor:Actor,id:string){
    if(id===STANDARD_EXAM_ID){
      const standard=this.exams.getExam(id);
      if(standard?.createdBy==="system")return standard;
    }
    return this.requireExam(actor,id);
  }

  evidenceIndex(actor:Actor){
    return this.exams.db.prepare(`
      SELECT s.id AS sessionId,s.status,s.startedAt,s.examId,e.title,c.name,c.email,
        (SELECT COUNT(*) FROM ExamEvent v WHERE v.sessionId=s.id AND v.purgeAt>?) AS events
      FROM AssessmentSession s JOIN Exam e ON s.examId=e.id JOIN Candidate c ON c.id=s.candidateId
      WHERE ?='admin' OR e.createdBy=? OR (e.id=? AND e.createdBy='system')
      ORDER BY s.startedAt DESC
    `).all(this.now(),actor.role,actor.id,STANDARD_EXAM_ID);
  }

  private requireExam(actor: Actor, examId: string): ExamRecord {
    const exam = this.exams.getExam(examId);
    // Return 404 (not 403) for other recruiters' exams so ids cannot be probed (IDOR).
    if (!exam || (actor.role !== "admin" && exam.createdBy !== actor.id)) {
      throw new ServiceError(404, "EXAM_NOT_FOUND", "Exam not found");
    }
    return exam;
  }

  private assertEditable(exam: ExamRecord, what: string): void {
    if (exam.status === "ARCHIVED")
      throw new ServiceError(409, "EXAM_ARCHIVED", `Archived exams cannot be modified (${what})`);
    if (exam.status === "PUBLISHED" && this.exams.countAttempts(exam.id) > 0) {
      throw new ServiceError(
        409,
        "EXAM_LOCKED",
        `This published exam already has attempts, so ${what} is locked. Clone the exam to make a new version.`
      );
    }
  }

  private toInput(e: ExamRecord): Record<string, unknown> {
    return {
      title: e.title,
      description: e.description,
      instructions: e.instructions,
      durationMinutes: e.durationMinutes,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      passingType: e.passingType,
      passingValue: e.passingValue,
      negativeMarking: e.negativeMarking,
      negativeMarkFraction: e.negativeMarkFraction,
      shuffleQuestions: e.shuffleQuestions,
      shuffleOptions: e.shuffleOptions,
      proctoring: e.proctoring,
    };
  }

  private parseExam(input: unknown): ExamInput {
    const parsed = examInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid exam",
        parsed.error.flatten()
      );
    }
    return parsed.data;
  }

  // ------------------------------------------------------------------ exam CRUD
  createExam(actor: Actor, input: unknown): ExamRecord {
    const data = this.parseExam(input);
    const now = this.now();
    const exam: ExamRecord = {
      id: crypto.randomUUID(),
      ...data,
      status: "DRAFT",
      version: 1,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    };
    this.exams.insertExam(exam);
    this.access.audit(actor, "EXAM_CREATED", "Exam", exam.id, { title: exam.title });
    return exam;
  }

  listExams(actor: Actor) {
    return this.exams
      .listExams(actor.role === "admin" ? undefined : actor.id)
      .map((e) => ({
        ...e,
        questionCount: this.exams.listQuestions(e.id).length,
        attemptCount: this.exams.countAttempts(e.id),
      }));
  }

  getExam(actor: Actor, examId: string) {
    const exam = this.requireExam(actor, examId);
    return {
      exam,
      questions: this.exams.listQuestions(examId),
      attemptCount: this.exams.countAttempts(examId),
    };
  }

  updateExam(actor: Actor, examId: string, patch: unknown): ExamRecord {
    const exam = this.requireExam(actor, examId);
    if (exam.status === "ARCHIVED")
      throw new ServiceError(409, "EXAM_ARCHIVED", "Archived exams cannot be modified");
    if (!patch || typeof patch !== "object")
      throw new ServiceError(400, "VALIDATION_ERROR", "Invalid exam payload");

    const merged = this.parseExam({ ...this.toInput(exam), ...(patch as object) });

    if (exam.status === "PUBLISHED" && this.exams.countAttempts(examId) > 0) {
      const current = this.toInput(exam);
      const changed = LOCKED_FIELDS_WITH_ATTEMPTS.filter(
        (k) =>
          JSON.stringify((merged as Record<string, unknown>)[k]) !==
          JSON.stringify(current[k])
      );
      if (changed.length > 0) {
        throw new ServiceError(
          409,
          "EXAM_LOCKED",
          `Published exam has attempts; these fields are locked: ${changed.join(", ")}. Clone the exam to change them.`,
          { lockedFields: changed }
        );
      }
    }

    if (exam.status === "PUBLISHED") this.validateForPublish({ ...exam, ...merged });

    const updated: ExamRecord = {
      ...exam,
      ...merged,
      version: exam.version + 1,
      updatedAt: this.now(),
    };
    this.exams.updateExam(updated);
    this.access.audit(actor, "EXAM_UPDATED", "Exam", examId, {
      fields: Object.keys(patch as object),
    });
    return updated;
  }

  deleteExam(actor: Actor, examId: string): { deleted: boolean; archived: boolean } {
    const exam = this.requireExam(actor, examId);
    if (this.exams.countAttempts(examId) > 0) {
      this.exams.updateExam({ ...exam, status: "ARCHIVED", updatedAt: this.now() });
      this.access.audit(actor, "EXAM_ARCHIVED", "Exam", examId, {});
      return { deleted: false, archived: true };
    }
    this.exams.deleteExam(examId);
    this.access.audit(actor, "EXAM_DELETED", "Exam", examId, { title: exam.title });
    return { deleted: true, archived: false };
  }

  private validateForPublish(exam: ExamRecord): void {
    const questions = this.exams.listQuestions(exam.id);
    if (questions.length === 0)
      throw new ServiceError(
        422,
        "EXAM_INCOMPLETE",
        "An exam needs at least one question before it can be published"
      );
    const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
    if (exam.passingType === "MARKS" && exam.passingValue > totalMarks) {
      throw new ServiceError(
        422,
        "INVALID_PASSING_CRITERIA",
        `Passing marks (${exam.passingValue}) exceed the total marks available (${totalMarks})`
      );
    }
    if (exam.passingType === "PERCENT" && (exam.passingValue <= 0 || exam.passingValue > 100)) {
      throw new ServiceError(422, "INVALID_PASSING_CRITERIA", "Passing percentage must be between 0 and 100");
    }
    if (exam.endsAt && Date.parse(exam.endsAt) <= this.clock().getTime()) {
      throw new ServiceError(422, "INVALID_WINDOW", "The exam window has already ended");
    }
  }

  publishExam(actor: Actor, examId: string): ExamRecord {
    const exam = this.requireExam(actor, examId);
    if (exam.status === "ARCHIVED")
      throw new ServiceError(409, "EXAM_ARCHIVED", "Archived exams cannot be published");
    this.validateForPublish(exam);
    const updated: ExamRecord = { ...exam, status: "PUBLISHED", updatedAt: this.now() };
    this.exams.updateExam(updated);
    this.access.audit(actor, "EXAM_PUBLISHED", "Exam", examId, { version: exam.version });
    return updated;
  }

  cloneExam(actor: Actor, examId: string): ExamRecord {
    const src = this.requireExam(actor, examId);
    const now = this.now();
    const copy: ExamRecord = {
      ...src,
      id: crypto.randomUUID(),
      title: `${src.title} (copy)`.slice(0, 200),
      status: "DRAFT",
      version: 1,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    };
    this.exams.insertExam(copy);
    for (const q of this.exams.listQuestions(examId)) {
      this.exams.insertQuestion({
        ...q,
        id: crypto.randomUUID(),
        examId: copy.id,
        createdAt: now,
        updatedAt: now,
      });
    }
    this.access.audit(actor, "EXAM_CLONED", "Exam", copy.id, { sourceExamId: examId });
    return copy;
  }

  // ------------------------------------------------------------------ question CRUD
  addQuestion(actor: Actor, examId: string, input: unknown): QuestionRecord {
    const exam = this.requireExam(actor, examId);
    this.assertEditable(exam, "adding questions");
    const v = validateQuestionInput(input);
    if (!v.ok) throw new ServiceError(400, "INVALID_QUESTION", v.message, v.details);
    const now = this.now();
    const q: QuestionRecord = {
      id: crypto.randomUUID(),
      examId,
      position: this.exams.nextPosition(examId),
      ...v.data,
      createdAt: now,
      updatedAt: now,
    };
    this.exams.insertQuestion(q);
    this.access.audit(actor, "QUESTION_ADDED", "Question", q.id, { examId, type: q.type });
    return q;
  }

  updateQuestion(actor: Actor, examId: string, questionId: string, input: unknown): QuestionRecord {
    const exam = this.requireExam(actor, examId);
    this.assertEditable(exam, "editing questions");
    const existing = this.exams.getQuestion(questionId);
    if (!existing || existing.examId !== examId)
      throw new ServiceError(404, "QUESTION_NOT_FOUND", "Question not found");
    const v = validateQuestionInput(input);
    if (!v.ok) throw new ServiceError(400, "INVALID_QUESTION", v.message, v.details);
    const updated: QuestionRecord = { ...existing, ...v.data, updatedAt: this.now() };
    this.exams.updateQuestion(updated);
    this.access.audit(actor, "QUESTION_UPDATED", "Question", questionId, { examId });
    return updated;
  }

  deleteQuestion(actor: Actor, examId: string, questionId: string): void {
    const exam = this.requireExam(actor, examId);
    this.assertEditable(exam, "deleting questions");
    const existing = this.exams.getQuestion(questionId);
    if (!existing || existing.examId !== examId)
      throw new ServiceError(404, "QUESTION_NOT_FOUND", "Question not found");
    if (exam.status === "PUBLISHED" && this.exams.listQuestions(examId).length <= 1)
      throw new ServiceError(
        409,
        "LAST_QUESTION",
        "A published exam must keep at least one question"
      );
    this.exams.deleteQuestion(questionId);
    this.access.audit(actor, "QUESTION_DELETED", "Question", questionId, { examId });
  }

  // ------------------------------------------------------------------ public / candidate
  publicExamInfo(examId: string) {
    const exam = this.exams.getExam(examId);
    if (!exam || exam.status !== "PUBLISHED")
      throw new ServiceError(404, "EXAM_NOT_FOUND", "Exam not found or not open");
    const now = this.clock().getTime();
    const windowState =
      exam.startsAt && now < Date.parse(exam.startsAt)
        ? "NOT_OPEN"
        : exam.endsAt && now > Date.parse(exam.endsAt)
        ? "CLOSED"
        : "OPEN";
    const questions = this.exams.listQuestions(examId);
    return {
      id: exam.id,
      title: exam.title,
      description: exam.description,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      startsAt: exam.startsAt,
      endsAt: exam.endsAt,
      questionCount: questions.length,
      totalMarks: questions.reduce((s, q) => s + q.marks, 0),
      negativeMarking: exam.negativeMarking,
      windowState,
      proctoring: exam.proctoring,
    };
  }

  async startAttempt(examId: string, rawInput: unknown) {
    const info = this.publicExamInfo(examId);
    const exam = this.exams.getExam(examId)!;
    const parsed = startAttemptSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ServiceError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid input",
        parsed.error.flatten().fieldErrors
      );
    }
    if (info.windowState === "NOT_OPEN")
      throw new ServiceError(403, "EXAM_NOT_OPEN", "This exam has not opened yet");
    if (info.windowState === "CLOSED")
      throw new ServiceError(410, "EXAM_CLOSED", "This exam window has closed");

    const { name, email, cameraCheck } = parsed.data;
    if (exam.proctoring.cameraRequired && !cameraCheck) {
      throw new ServiceError(
        422,
        "CAMERA_CHECK_REQUIRED",
        "A camera check must be completed before starting this exam"
      );
    }
    if (exam.proctoring.cameraRequired && cameraCheck?.faceCheck !== "PASSED") {
      throw new ServiceError(
        422,
        "CAMERA_CHECK_FAILED",
        "The camera check did not detect your face. Adjust your camera and lighting, then retry."
      );
    }
    if(exam.proctoring.screenShareRequired && !parsed.data.screenGranted)
      throw new ServiceError(422,"SCREEN_REQUIRED","Share your screen before starting.");
    if (this.exams.findAttemptByEmail(examId, email)) {
      throw new ServiceError(
        409,
        "ALREADY_ATTEMPTED",
        "An attempt for this email already exists for this exam"
      );
    }

    const startedAt = this.clock();
    const byDuration = startedAt.getTime() + exam.durationMinutes * 60_000;
    const expiresAt = new Date(
      exam.endsAt ? Math.min(byDuration, Date.parse(exam.endsAt)) : byDuration
    );

    const token = generateSessionToken();
    const session = await this.sessions.createSessionWithConsent({
      candidateName: name,
      candidateEmail: email,
      sessionTokenHash: hashSessionToken(token),
      startedAt,
      expiresAt,
      webcamConsent: exam.proctoring.cameraRequired,
      screenConsent: exam.proctoring.screenShareRequired,
      defaultLanguage: "python",
      initialCode: "",
    });
    this.exams.attachExam(session.id, examId, crypto.randomUUID(), cameraCheck ?? null);

    return {
      sessionId: session.id,
      sessionToken: token,
      startedAt: startedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      status: "IN_PROGRESS" as SessionStatus,
    };
  }

  private async loadAttempt(sessionId: string, token: string) {
    const session = await this.sessions.findSessionById(sessionId, false);
    if (!session) throw new ServiceError(404, "SESSION_NOT_FOUND", "Attempt not found");
    if (!verifySessionToken(token, session.sessionTokenHash))
      throw new ServiceError(401, "INVALID_SESSION_TOKEN", "Unauthorized: invalid session token");
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!meta) throw new ServiceError(404, "NOT_AN_EXAM_ATTEMPT", "This session is not an exam attempt");
    const exam = this.exams.getExam(meta.examId);
    if (!exam) throw new ServiceError(404, "EXAM_NOT_FOUND", "Exam not found");
    return { session, meta, exam };
  }

  /** Finalizes an overdue IN_PROGRESS attempt (past deadline + grace) so autosaved answers get graded. */
  private async expireIfOverdue(sessionId: string): Promise<void> {
    const session = await this.sessions.findSessionById(sessionId, false);
    if (!session || session.status !== "IN_PROGRESS") return;
    if (evaluateSubmissionDeadline(session.expiresAt, this.clock()).isHardExpired) {
      await this.finalize(sessionId, "EXPIRED", "SYSTEM_EXPIRATION");
    }
  }

  private async finalize(
    sessionId: string,
    status: "SUBMITTED" | "EXPIRED",
    source: SubmissionSource
  ): Promise<boolean> {
    const ok = await this.sessions.atomicFinalizeSession({
      sessionId,
      finalStatus: status,
      submittedCode: "",
      language: "python",
      submittedAt: this.clock(),
      submissionSource: source,
    });
    if (ok) {
      this.gradeAttempt(sessionId);
      await this.autoGradeCodingAnswers(sessionId);
    }
    return ok;
  }

  /** Runs candidate code against visible sample test cases only (never exposes hidden tests). */
  async runCandidateCode(sessionId: string, token: string, rawBody: unknown) {
    const { session, exam } = await this.loadAttempt(sessionId, token);
    if (session.status !== "IN_PROGRESS" || this.clock() >= session.expiresAt) {
      throw new ServiceError(409, "ATTEMPT_FINALIZED", "This attempt is closed");
    }
    if (!rawBody || typeof rawBody !== "object") {
      throw new ServiceError(400, "VALIDATION_ERROR", "Invalid run payload");
    }
    const body = rawBody as { questionId?: unknown; language?: unknown; code?: unknown };
    const question = this.exams.getQuestion(String(body.questionId ?? ""));
    if (!question || question.examId !== exam.id || question.type !== "CODING") {
      throw new ServiceError(404, "QUESTION_NOT_FOUND", "Coding question not found");
    }
    const cfg = question.config as CodingConfig;
    const lang = String(body.language ?? "") as CodingConfig["languages"][number];
    if (!cfg.languages.includes(lang)) {
      throw new ServiceError(400, "INVALID_LANGUAGE", `Language ${lang} is not allowed for this question`);
    }
    const code = typeof body.code === "string" ? body.code.slice(0, 100_000) : "";
    const visibleCases = cfg.testCases.filter((tc) => tc.visible);
    if (visibleCases.length === 0) {
      return {
        supported: true,
        results: [],
        passedCount: 0,
        totalCount: 0,
        awardedMarks: 0,
        maxMarks: 0,
      };
    }
    return executeCodingTestCases({
      language: lang,
      code,
      testCases: visibleCases,
      timeLimitMs: cfg.timeLimitMs,
      includeHiddenOutput: false,
    });
  }

  /** Evaluates submitted coding answers against ALL test cases (visible + hidden) in the sandbox. */
  async autoGradeCodingAnswers(sessionId: string): Promise<void> {
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!meta) return;
    const exam = this.exams.getExam(meta.examId);
    if (!exam) return;
    const questions = this.exams.listQuestions(exam.id);
    const codingQuestions = questions.filter((q) => q.type === "CODING");
    if (codingQuestions.length === 0) return;

    const existing = new Map(this.exams.getAnswers(sessionId).map((a) => [a.questionId, a]));
    const now = this.now();
    let changed = false;

    for (const q of codingQuestions) {
      const ans = existing.get(q.id);
      if (!ans || ans.gradedBy) continue;
      const resp = ans.response as { language?: CodingConfig["languages"][number]; code?: string } | null;
      const code = typeof resp?.code === "string" ? resp.code : "";
      const language = resp?.language;
      if (!code.trim() || !language) continue;

      const cfg = q.config as CodingConfig;
      const run = await executeCodingTestCases({
        language,
        code,
        testCases: cfg.testCases,
        timeLimitMs: cfg.timeLimitMs,
        includeHiddenOutput: true,
      });

      if (run.supported) {
        const detailSummary = run.results
          .map((r) => `${r.testCaseId}(${r.visible ? "vis" : "hid"}):${r.passed ? "PASS" : r.timedOut ? "TLE" : "FAIL"}`)
          .join(", ");
        const note = `Sandbox auto-grade: ${run.passedCount}/${run.totalCount} test cases passed (${run.awardedMarks}/${run.maxMarks} marks). [${detailSummary}]`;
        this.exams.saveAutoGrade(sessionId, q.id, run.awardedMarks, "AUTO_GRADED", now, note);
        changed = true;
      }
    }

    if (changed) {
      this.recomputeResult(sessionId, exam, questions);
    }
  }

  private gazeDisabled(id:string){
    return Boolean(this.exams.db.prepare("SELECT gazeDisabled FROM AssessmentSession WHERE id=?").get(id)?.gazeDisabled);
  }

  async visionAttempt(sessionId:string, token:string, raw:unknown){
    const {session,exam}=await this.loadAttempt(sessionId,token);
    if(session.status!=="IN_PROGRESS" || this.clock()>=session.expiresAt)
      throw new ServiceError(409,"CLOSED","Attempt closed");
    const p=exam.proctoring;
    const disabled=this.gazeDisabled(sessionId);
    const effective={...p,gaze:{...p.gaze,enabled:p.gaze.enabled&&!disabled}};
    if(disabled && !p.face.enabled && !p.phone.enabled) return {unavailable:false,gazeDisabled:true};
    const {image,alerts,unavailable,faceState,phoneState}=await analyze(sessionId,raw,effective,+this.clock());
    const monitor=new Monitor(this.exams.db,this.clock());
    monitor.sample(sessionId,faceState,phoneState,p.retentionDays);
    const saved:string[]=[];
    for(const alert of alerts){
      if(alert.kind==="GAZE" && this.gazeDisabled(sessionId)) continue;
      const result=monitor.record(sessionId,exam.id,session.candidateId,p,{...alert,image});
      if(result.accepted)saved.push(alert.kind);
    }
    return {unavailable,gazeDisabled:disabled,faceState,phoneState,saved};
  }

  async monitorAttempt(sessionId:string,token:string,raw:unknown) {
    const {session,exam}=await this.loadAttempt(sessionId,token);
    const prepared=await prepareEvent(raw,exam.proctoring);
    const result=new Monitor(this.exams.db,this.clock()).record(sessionId,exam.id,session.candidateId,exam.proctoring,prepared);
    const limit=exam.proctoring.tabSwitch;
    const submitted=limit.enabled && limit.autoSubmit && result.count>=limit.maxViolations;
    if(submitted) await this.finalize(sessionId,"SUBMITTED","AUTO_VIOLATION");
    return {...result,submitted};
  }

  evidence(actor:Actor,sessionId:string,change?:unknown,summaryOnly=false) {
    const meta=this.exams.getAttemptMeta(sessionId);
    if(!meta) throw new ServiceError(404,"MISSING","Attempt unavailable");
    const exam=this.reviewExam(actor,meta.examId);
    const who=this.exams.db.prepare(`SELECT c.name,c.email,s.status,s.candidateId FROM AssessmentSession s JOIN Candidate c ON c.id=s.candidateId WHERE s.id=? AND s.examId=?`).get(sessionId,exam.id);
    if(!who)throw new ServiceError(404,"MISSING","Candidate unavailable");
    if(actor.role!=="admin" && exam.id===STANDARD_EXAM_ID && change && typeof change==="object" && "decision" in change && change.decision==="Delete")
      throw new ServiceError(403,"FORBIDDEN","Only admins can delete standard exam evidence");
    const monitor=new Monitor(this.exams.db,this.clock());
    if(change && typeof change==="object" && "disableGaze" in change && change.disableGaze===true){
      this.exams.db.prepare("UPDATE AssessmentSession SET gazeDisabled=1 WHERE id=?").run(sessionId);
      this.access.audit(actor,"GAZE_DISABLED","AssessmentSession",sessionId,{});
    } else if(change!==undefined) monitor.change(sessionId,actor.id,change,(decision,eventId)=>
      this.access.audit(actor,"EVIDENCE_REVIEW","AssessmentSession",sessionId,{decision,eventId}));
    const p=exam.proctoring;
    const visionEnabled=p.cameraRequired && (p.face.enabled || p.phone.enabled || (p.gaze.enabled && !this.gazeDisabled(sessionId)));
    return {attempt:{...who,sessionId,examId:exam.id,title:exam.title},canDelete:actor.role==="admin"||exam.createdBy===actor.id,visionEnabled,health:monitor.health(sessionId),gazeDisabled:this.gazeDisabled(sessionId),events:summaryOnly?[]:monitor.timeline(sessionId),...monitor.summary(sessionId)};
  }

  async getAttemptView(sessionId: string, token: string) {
    await this.loadAttempt(sessionId, token);
    await this.expireIfOverdue(sessionId);
    const { session, meta, exam } = await this.loadAttempt(sessionId, token);
    const base = {
      sessionId,
      status: session.status,
      startedAt: session.startedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      submittedAt: session.submittedAt?.toISOString() ?? null,
      serverNow: this.now(),
      candidateName: (await this.sessions.findSessionById(sessionId, true))?.candidate?.name ?? "",
      exam: {
        id: exam.id,
        title: exam.title,
        instructions: exam.instructions,
        durationMinutes: exam.durationMinutes,
        negativeMarking: exam.negativeMarking,
        proctoring: this.gazeDisabled(sessionId)?{...exam.proctoring,gaze:{...exam.proctoring.gaze,enabled:false}}:exam.proctoring,
      },
    };
    if (session.status !== "IN_PROGRESS") {
      return { ...base, questions: [], answers: {} };
    }

    let questions = this.exams.listQuestions(exam.id);
    if (exam.shuffleQuestions) questions = seededShuffle(questions, meta.shuffleSeed);
    const answers: Record<string, { response: unknown; updatedAt: string }> = {};
    for (const a of this.exams.getAnswers(sessionId)) {
      if (a.response !== null) answers[a.questionId] = { response: a.response, updatedAt: a.updatedAt };
    }
    return {
      ...base,
      questions: questions.map((q) =>
        sanitizeQuestionForCandidate(q, exam.shuffleOptions, meta.shuffleSeed)
      ),
      answers,
    };
  }

  private writeAnswers(
    examId: string,
    sessionId: string,
    items: { questionId: string; response?: unknown }[]
  ): number {
    const questions = new Map(this.exams.listQuestions(examId).map((q) => [q.id, q]));
    const now = this.now();
    const prepared: { questionId: string; response: unknown }[] = [];
    for (const item of items) {
      const q = questions.get(item.questionId);
      if (!q) throw new ServiceError(400, "UNKNOWN_QUESTION", "Answer refers to an unknown question");
      const parsed = answerResponseSchemas[q.type].safeParse(item.response);
      if (!parsed.success)
        throw new ServiceError(400, "INVALID_ANSWER", `Invalid answer format for ${q.type}`);
      if (q.type === "MCQ_SINGLE" || q.type === "MCQ_MULTI") {
        const valid = new Set((q.config as McqSingleConfig).options.map((o) => o.id));
        const sel = (parsed.data as { selected: string | string[] | null }).selected;
        const ids = Array.isArray(sel) ? sel : sel ? [sel] : [];
        if (ids.some((id) => !valid.has(id)))
          throw new ServiceError(400, "INVALID_OPTION", "Answer contains an unknown option");
      }
      if (q.type === "CODING") {
        const lang = (parsed.data as { language: CodingConfig["languages"][number] }).language;
        if (!(q.config as CodingConfig).languages.includes(lang))
          throw new ServiceError(400, "INVALID_LANGUAGE", "Language is not allowed for this question");
      }
      prepared.push({ questionId: q.id, response: parsed.data });
    }
    for (const p of prepared) this.exams.upsertAnswer(sessionId, p.questionId, p.response, now);
    return prepared.length;
  }

  async saveAnswers(sessionId: string, token: string, rawBody: unknown) {
    await this.loadAttempt(sessionId, token);
    await this.expireIfOverdue(sessionId);
    const { session, exam } = await this.loadAttempt(sessionId, token);
    if (session.status !== "IN_PROGRESS")
      throw new ServiceError(409, "ATTEMPT_FINALIZED", "This attempt has already been finalized", {
        status: session.status,
      });
    const parsed = saveAnswersSchema.safeParse(rawBody);
    if (!parsed.success)
      throw new ServiceError(400, "VALIDATION_ERROR", "Invalid answers payload");
    const saved = this.writeAnswers(exam.id, sessionId, parsed.data.answers);
    return { saved, savedAt: this.now() };
  }

  async submitAttempt(
    sessionId: string,
    token: string,
    source: AttemptSubmitSource,
    finalAnswers?: unknown
  ) {
    const { session, exam } = await this.loadAttempt(sessionId, token);
    if (session.status !== "IN_PROGRESS") {
      throw new ServiceError(409, "ALREADY_FINALIZED", "This attempt has already been finalized", {
        status: session.status,
        submittedAt: session.submittedAt?.toISOString() ?? null,
      });
    }

    const now = this.clock();
    const deadline = evaluateSubmissionDeadline(session.expiresAt, now);
    if (deadline.isHardExpired) {
      await this.finalize(sessionId, "EXPIRED", "SYSTEM_EXPIRATION");
      throw new ServiceError(
        410,
        "SUBMISSION_DEADLINE_EXCEEDED",
        "Submission rejected: the deadline and grace period have passed. Saved answers were graded."
      );
    }

    if (finalAnswers !== undefined && finalAnswers !== null) {
      const parsed = saveAnswersSchema.safeParse(finalAnswers);
      if (!parsed.success)
        throw new ServiceError(400, "VALIDATION_ERROR", "Invalid answers payload");
      this.writeAnswers(exam.id, sessionId, parsed.data.answers);
    }

    const finalStatus =
      source === "AUTO_EXPIRATION" || !deadline.isWithinStandardWindow ? "EXPIRED" : "SUBMITTED";
    const ok = await this.finalize(sessionId, finalStatus, source);
    if (!ok) {
      const latest = await this.sessions.findSessionById(sessionId, false);
      throw new ServiceError(409, "ALREADY_FINALIZED", "Concurrent submission detected", {
        status: latest?.status ?? "SUBMITTED",
      });
    }
    return { sessionId, status: finalStatus, submittedAt: now.toISOString() };
  }

  // ------------------------------------------------------------------ grading
  /** Auto-grades every question (idempotent; never overwrites manual grades) and stores the result. */
  gradeAttempt(sessionId: string): void {
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!meta) return;
    const exam = this.exams.getExam(meta.examId);
    if (!exam) return;
    const questions = this.exams.listQuestions(exam.id);
    const existing = new Map(this.exams.getAnswers(sessionId).map((a) => [a.questionId, a]));
    const now = this.now();
    for (const q of questions) {
      const a = existing.get(q.id);
      if (a?.gradedBy) continue;
      const res = gradeQuestion(q, a?.response ?? null, {
        enabled: exam.negativeMarking,
        fraction: exam.negativeMarkFraction,
      });
      this.exams.saveAutoGrade(sessionId, q.id, res.awarded, res.state, now);
    }
    this.recomputeResult(sessionId, exam, questions);
  }

  private recomputeResult(sessionId: string, exam: ExamRecord, questions: QuestionRecord[]) {
    const result = computeAttemptResult(exam, questions, this.exams.getAnswers(sessionId));
    this.exams.setResult(sessionId, result);
    return result;
  }

  private async sweepAndGrade(examId: string): Promise<void> {
    await this.sessions.expireOverdueSessions(new Date(this.clock().getTime() - 30_000));
    for (const id of this.exams.listUngradedFinalized(examId)) this.gradeAttempt(id);
  }

  // ------------------------------------------------------------------ recruiter views
  private async buildRow(sessionId: string): Promise<AttemptRow | null> {
    const session = await this.sessions.findSessionById(sessionId, true);
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!session || !meta) return null;
    const inProgress = session.status === "IN_PROGRESS";
    const percent =
      meta.totalScore !== null && meta.maxScore
        ? Math.round((meta.totalScore / meta.maxScore) * 10000) / 100
        : null;
    return {
      sessionId,
      candidateName: session.candidate?.name ?? "Unknown",
      candidateEmail: session.candidate?.email ?? "",
      status: session.status,
      startedAt: session.startedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      submittedAt: session.submittedAt?.toISOString() ?? null,
      timeLeftSeconds: inProgress
        ? Math.max(0, Math.ceil((session.expiresAt.getTime() - this.clock().getTime()) / 1000))
        : null,
      totalScore: meta.totalScore,
      maxScore: meta.maxScore,
      percent,
      result: inProgress
        ? "IN_PROGRESS"
        : meta.passed === null
        ? "PENDING"
        : meta.passed
        ? "PASS"
        : "FAIL",
      gradingStatus: meta.gradingStatus,
      ...new Monitor(this.exams.db,this.clock()).summary(sessionId),
    };
  }

  async listAttempts(actor: Actor, examId: string, query: AttemptQuery = {}): Promise<AttemptRow[]> {
    this.requireExam(actor, examId);
    await this.sweepAndGrade(examId);
    const rows = (
      await Promise.all(this.exams.listAttemptSessionIds(examId).map((id) => this.buildRow(id)))
    ).filter((r): r is AttemptRow => r !== null);

    let out = rows;
    if (query.status) out = out.filter((r) => r.status === query.status);
    if (query.result) out = out.filter((r) => r.result === query.result);
    if (query.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      out = out.filter(
        (r) => r.candidateName.toLowerCase().includes(q) || r.candidateEmail.toLowerCase().includes(q)
      );
    }
    const dir = query.order === "asc" ? 1 : -1;
    const key = (r: AttemptRow): number | string =>
      query.sortBy === "score"
        ? r.percent ?? -1
        : query.sortBy === "risk"
        ? r.riskScore
        : query.sortBy === "status"
        ? r.status
        : Date.parse(r.startedAt);
    out = [...out].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * dir;
    });
    return out;
  }

  async exportCsv(actor: Actor, examId: string): Promise<string> {
    const exam = this.requireExam(actor, examId);
    const rows = await this.listAttempts(actor, examId, { sortBy: "startedAt", order: "asc" });
    const header = [
      "sessionId","candidateName","candidateEmail","status","startedAt","submittedAt",
      "score","maxScore","percent","result","gradingStatus","riskLevel","riskScore","tabSwitches",
    ];
    const lines = [header.join(",")];
    for (const r of rows) {
      lines.push(
        [
          r.sessionId, r.candidateName, r.candidateEmail, r.status, r.startedAt, r.submittedAt,
          r.totalScore, r.maxScore, r.percent, r.result, r.gradingStatus, r.riskLevel,
          r.riskScore, r.tabSwitchCount,
        ]
          .map(csvCell)
          .join(",")
      );
    }
    this.access.audit(actor, "RESULTS_EXPORTED", "Exam", examId, { rows: rows.length, title: exam.title });
    return lines.join("\n") + "\n";
  }

  async getAttemptDetail(actor: Actor, sessionId: string) {
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!meta) throw new ServiceError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
    const exam = this.requireExam(actor, meta.examId);
    await this.sweepAndGrade(exam.id);
    const row = await this.buildRow(sessionId);
    if (!row) throw new ServiceError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
    const questions = this.exams.listQuestions(exam.id);
    const answers = this.exams.getAnswers(sessionId);
    const fresh = this.exams.getAttemptMeta(sessionId)!;
    return {
      attempt: row,
      exam: {
        id: exam.id,
        title: exam.title,
        passingType: exam.passingType,
        passingValue: exam.passingValue,
        negativeMarking: exam.negativeMarking,
      },
      cameraCheck: fresh.cameraCheck,
      result: computeAttemptResult(exam, questions, answers),
      questions: questions.map((q) => ({
        ...q,
        answer: answers.find((a) => a.questionId === q.id) ?? null,
      })),
      audit: this.access.listAudit(actor, sessionId),
    };
  }

  async gradeAnswer(
    actor: Actor,
    sessionId: string,
    questionId: string,
    awarded: unknown,
    note: unknown
  ) {
    const meta = this.exams.getAttemptMeta(sessionId);
    if (!meta) throw new ServiceError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
    const exam = this.requireExam(actor, meta.examId);
    const session = await this.sessions.findSessionById(sessionId, false);
    if (!session || session.status === "IN_PROGRESS")
      throw new ServiceError(409, "ATTEMPT_IN_PROGRESS", "Attempts can only be graded after they are finalized");
    const question = this.exams.getQuestion(questionId);
    if (!question || question.examId !== exam.id)
      throw new ServiceError(404, "QUESTION_NOT_FOUND", "Question not found");
    if (question.type === "MCQ_SINGLE" || question.type === "MCQ_MULTI")
      throw new ServiceError(400, "AUTO_GRADED_QUESTION", "Objective questions are graded automatically");
    if (typeof awarded !== "number" || !Number.isFinite(awarded) || awarded < 0 || awarded > question.marks)
      throw new ServiceError(400, "INVALID_MARKS", `Marks must be a number between 0 and ${question.marks}`);

    this.gradeAttempt(sessionId); // make sure rows exist
    const text = typeof note === "string" ? note.trim().slice(0, 2000) || null : null;
    const rounded = Math.round(awarded * 100) / 100;
    this.exams.saveManualGrade(sessionId, questionId, rounded, text, actor.id, this.now());
    const result = this.recomputeResult(sessionId, exam, this.exams.listQuestions(exam.id));
    this.access.audit(actor, "ANSWER_GRADED", "Attempt", sessionId, {
      questionId,
      awarded: rounded,
      examId: exam.id,
    });
    return result;
  }
}

export type { AnswerRecord };
