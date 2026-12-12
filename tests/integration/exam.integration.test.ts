import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { SqliteSessionRepository } from "@/repositories/sqliteSessionRepository";
import { AccessRepository } from "@/repositories/accessRepository";
import { ExamRepository } from "@/repositories/examRepository";
import { AccessService, USER_COOKIE_NAME } from "@/services/accessService";
import { ExamService } from "@/services/examService";
import * as container from "@/services/container";
import type { Actor } from "@/types/exam";

let now = new Date("2026-12-12T10:00:00.000Z");
const clock = () => now;
const advance = (seconds: number) => {
  now = new Date(now.getTime() + seconds * 1000);
};

interface Env {
  access: AccessService;
  exams: ExamService;
  admin: Actor;
  alice: Actor;
  bob: Actor;
}

function makeEnv(): Env {
  const sessions = new SqliteSessionRepository(":memory:");
  const access = new AccessService(new AccessRepository(sessions.db), clock);
  const exams = new ExamService(new ExamRepository(sessions.db), sessions, access, clock);
  process.env.ADMIN_EMAIL = "admin@example.com";
  process.env.ADMIN_PASSWORD = "Admin-Password-1";
  access.bootstrapAdminFromEnv();
  const adminLogin = access.login("admin@example.com", "Admin-Password-1");
  const admin: Actor = adminLogin.user;
  const mk = (email: string) => {
    access.createUser(admin, { email, name: email, password: "Recruiter-Pass-1", role: "recruiter" });
    return access.login(email, "Recruiter-Pass-1").user as Actor;
  };
  return { access, exams, admin, alice: mk("alice@example.com"), bob: mk("bob@example.com") };
}

const opt = (id: string, isCorrect: boolean) => ({ id, text: `Option ${id}`, isCorrect });
const examBody = (over: Record<string, unknown> = {}) => ({
  title: "Backend screening",
  description: "desc",
  instructions: "Read carefully",
  durationMinutes: 20,
  passingType: "PERCENT",
  passingValue: 50,
  proctoring: { cameraRequired: true },
  ...over,
});
const cameraOk = { faceCheck: "PASSED", brightness: 120, contrast: 40 };
const candidate = (email = "cand@example.com") => ({
  name: "Casey Candidate",
  email,
  consent: true,
  cameraCheck: cameraOk,
  screenGranted: true,
});

/** Builds a published exam: Q1 single MCQ (4 marks), Q2 descriptive (6 marks). */
function publishedExam(env: Env, over: Record<string, unknown> = {}) {
  const exam = env.exams.createExam(env.alice, examBody(over));
  const q1 = env.exams.addQuestion(env.alice, exam.id, {
    type: "MCQ_SINGLE", prompt: "2 + 2 = ?", marks: 4, explanation: "Because maths",
    config: { options: [opt("a", false), opt("b", true), opt("c", false)] },
  });
  const q2 = env.exams.addQuestion(env.alice, exam.id, {
    type: "DESCRIPTIVE", prompt: "Explain idempotency", marks: 6,
    config: { rubric: "Mention retries", maxWords: 200 },
  });
  env.exams.publishExam(env.alice, exam.id);
  return { exam, q1, q2 };
}

describe("exam lifecycle (service + real SQLite)", () => {
  let env: Env;
  beforeEach(() => {
    now = new Date("2026-12-12T10:00:00.000Z");
    env = makeEnv();
  });

  it("refuses to publish without questions or with unreachable passing marks", () => {
    const exam = env.exams.createExam(env.alice, examBody());
    expect(() => env.exams.publishExam(env.alice, exam.id)).toThrowError(
      expect.objectContaining({ statusCode: 422, code: "EXAM_INCOMPLETE" })
    );
    env.exams.addQuestion(env.alice, exam.id, {
      type: "MCQ_SINGLE", prompt: "Question 1?", marks: 2,
      config: { options: [opt("a", true), opt("b", false)] },
    });
    env.exams.updateExam(env.alice, exam.id, { passingType: "MARKS", passingValue: 10 });
    expect(() => env.exams.publishExam(env.alice, exam.id)).toThrowError(
      expect.objectContaining({ code: "INVALID_PASSING_CRITERIA" })
    );
    env.exams.updateExam(env.alice, exam.id, { passingValue: 2 });
    expect(env.exams.publishExam(env.alice, exam.id).status).toBe("PUBLISHED");
  });

  it("runs a full attempt: autosave, resume, submit, auto-grade, manual grade, pass", async () => {
    const { exam, q1, q2 } = publishedExam(env);
    const info = env.exams.publicExamInfo(exam.id);
    expect(info.questionCount).toBe(2);
    expect(info.totalMarks).toBe(10);

    // camera check is mandatory when the exam requires the camera
    await expect(
      env.exams.startAttempt(exam.id, { name: "Casey", email: "c@example.com", consent: true })
    ).rejects.toMatchObject({ code: "CAMERA_CHECK_REQUIRED" });
    await expect(
      env.exams.startAttempt(exam.id, { ...candidate(), consent: false })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      env.exams.startAttempt(exam.id, { ...candidate(), cameraCheck: { faceCheck: "FAILED" } })
    ).rejects.toMatchObject({ code: "CAMERA_CHECK_FAILED" });

    const att = await env.exams.startAttempt(exam.id, candidate());
    expect(Date.parse(att.expiresAt) - Date.parse(att.startedAt)).toBe(20 * 60_000);

    // duplicate attempt for the same email is rejected
    await expect(env.exams.startAttempt(exam.id, candidate())).rejects.toMatchObject({
      statusCode: 409,
      code: "ALREADY_ATTEMPTED",
    });

    // candidate payload must never leak answers, explanations or rubrics
    const view = await env.exams.getAttemptView(att.sessionId, att.sessionToken);
    const serialized = JSON.stringify(view);
    expect(view.questions).toHaveLength(2);
    expect(serialized).not.toContain("isCorrect");
    expect(serialized).not.toContain("Because maths");
    expect(serialized).not.toContain("Mention retries");

    // wrong token is rejected
    await expect(env.exams.getAttemptView(att.sessionId, "0".repeat(64))).rejects.toMatchObject({
      statusCode: 401,
    });

    // autosave + resume
    advance(60);
    await env.exams.saveAnswers(att.sessionId, att.sessionToken, {
      answers: [{ questionId: q1.id, response: { selected: "b" } }],
    });
    await expect(
      env.exams.saveAnswers(att.sessionId, att.sessionToken, {
        answers: [{ questionId: q1.id, response: { selected: "not-an-option" } }],
      })
    ).rejects.toMatchObject({ code: "INVALID_OPTION" });
    const resumed = await env.exams.getAttemptView(att.sessionId, att.sessionToken);
    expect(resumed.answers[q1.id].response).toEqual({ selected: "b" });

    // final answers are saved together with submit
    advance(60);
    const sub = await env.exams.submitAttempt(att.sessionId, att.sessionToken, "MANUAL", {
      answers: [{ questionId: q2.id, response: { text: "Safe to retry" } }],
    });
    expect(sub.status).toBe("SUBMITTED");
    await expect(env.exams.submitAttempt(att.sessionId, att.sessionToken, "MANUAL")).rejects.toMatchObject({
      statusCode: 409,
    });
    await expect(
      env.exams.saveAnswers(att.sessionId, att.sessionToken, {
        answers: [{ questionId: q1.id, response: { selected: "a" } }],
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // objective part graded, descriptive pending => no pass/fail yet
    let rows = await env.exams.listAttempts(env.alice, exam.id);
    expect(rows[0]).toMatchObject({ totalScore: 4, maxScore: 10, result: "PENDING", gradingStatus: "PENDING_REVIEW" });

    // MCQs cannot be hand-graded; marks are bounded
    await expect(env.exams.gradeAnswer(env.alice, att.sessionId, q1.id, 1, null)).rejects.toMatchObject({
      code: "AUTO_GRADED_QUESTION",
    });
    await expect(env.exams.gradeAnswer(env.alice, att.sessionId, q2.id, 7, null)).rejects.toMatchObject({
      code: "INVALID_MARKS",
    });
    const result = await env.exams.gradeAnswer(env.alice, att.sessionId, q2.id, 3, "Good but brief");
    expect(result).toMatchObject({ totalScore: 7, percent: 70, passed: true, gradingStatus: "GRADED" });

    rows = await env.exams.listAttempts(env.alice, exam.id);
    expect(rows[0].result).toBe("PASS");

    const detail = await env.exams.getAttemptDetail(env.alice, att.sessionId);
    expect(detail.audit.some((a) => a.action === "ANSWER_GRADED")).toBe(true);
    expect(detail.questions.find((q) => q.id === q2.id)?.answer?.gradeState).toBe("MANUALLY_GRADED");
  });

  it("applies negative marking and keeps scores non-negative", async () => {
    const { exam, q1 } = publishedExam(env, { negativeMarking: true, negativeMarkFraction: 0.5 });
    const att = await env.exams.startAttempt(exam.id, candidate());
    await env.exams.submitAttempt(att.sessionId, att.sessionToken, "MANUAL", {
      answers: [{ questionId: q1.id, response: { selected: "a" } }],
    });
    const [row] = await env.exams.listAttempts(env.alice, exam.id);
    expect(row.totalScore).toBe(0); // -2 clamped to 0
  });

  it("locks critical settings and questions once a published exam has attempts", async () => {
    const { exam, q1 } = publishedExam(env);
    // before attempts, edits are allowed
    env.exams.updateExam(env.alice, exam.id, { durationMinutes: 25 });

    await env.exams.startAttempt(exam.id, candidate());

    expect(() => env.exams.updateExam(env.alice, exam.id, { durationMinutes: 40 })).toThrowError(
      expect.objectContaining({ statusCode: 409, code: "EXAM_LOCKED" })
    );
    expect(() => env.exams.updateExam(env.alice, exam.id, { passingValue: 10 })).toThrowError(
      expect.objectContaining({ code: "EXAM_LOCKED" })
    );
    expect(() =>
      env.exams.addQuestion(env.alice, exam.id, {
        type: "DESCRIPTIVE", prompt: "New one", marks: 1, config: {},
      })
    ).toThrowError(expect.objectContaining({ code: "EXAM_LOCKED" }));
    expect(() => env.exams.deleteQuestion(env.alice, exam.id, q1.id)).toThrowError(
      expect.objectContaining({ code: "EXAM_LOCKED" })
    );

    // cosmetic edits and extending the window remain possible
    const ok = env.exams.updateExam(env.alice, exam.id, {
      title: "Backend screening v1.1",
      endsAt: "2027-01-01T00:00:00.000Z",
    });
    expect(ok.title).toBe("Backend screening v1.1");

    // deleting an exam with attempts archives it instead
    expect(env.exams.deleteExam(env.alice, exam.id)).toEqual({ deleted: false, archived: true });
    expect(() => env.exams.publicExamInfo(exam.id)).toThrowError(
      expect.objectContaining({ statusCode: 404 })
    );

    // clone creates an editable draft copy with the questions
    const clone = env.exams.cloneExam(env.alice, exam.id);
    expect(clone.status).toBe("DRAFT");
    expect(env.exams.getExam(env.alice, clone.id).questions).toHaveLength(2);
  });

  it("enforces the server-side deadline, grace period and expiry grading", async () => {
    const { exam, q1 } = publishedExam(env);
    const a = await env.exams.startAttempt(exam.id, candidate("a@example.com"));
    await env.exams.saveAnswers(a.sessionId, a.sessionToken, {
      answers: [{ questionId: q1.id, response: { selected: "b" } }],
    });

    // auto-submit at 00:00 still lands inside the 30s grace window and is recorded as EXPIRED
    advance(20 * 60 + 5);
    const auto = await env.exams.submitAttempt(a.sessionId, a.sessionToken, "AUTO_EXPIRATION");
    expect(auto.status).toBe("EXPIRED");

    // a candidate who never submits: the attempt is finalized and graded from autosaved answers
    now = new Date("2026-12-12T11:00:00.000Z");
    const b = await env.exams.startAttempt(exam.id, candidate("b@example.com"));
    await env.exams.saveAnswers(b.sessionId, b.sessionToken, {
      answers: [{ questionId: q1.id, response: { selected: "b" } }],
    });
    advance(20 * 60 + 120);
    const view = await env.exams.getAttemptView(b.sessionId, b.sessionToken);
    expect(view.status).toBe("EXPIRED");
    expect(view.questions).toHaveLength(0);
    await expect(
      env.exams.submitAttempt(b.sessionId, b.sessionToken, "MANUAL")
    ).rejects.toMatchObject({ statusCode: 409 });

    // late manual submit past the grace period is rejected with 410 and graded
    now = new Date("2026-12-12T13:00:00.000Z");
    const c = await env.exams.startAttempt(exam.id, candidate("c@example.com"));
    await env.exams.saveAnswers(c.sessionId, c.sessionToken, {
      answers: [{ questionId: q1.id, response: { selected: "b" } }],
    });
    advance(20 * 60 + 31);
    await expect(env.exams.submitAttempt(c.sessionId, c.sessionToken, "MANUAL")).rejects.toMatchObject({
      statusCode: 410,
    });

    const rows = await env.exams.listAttempts(env.alice, exam.id, { sortBy: "startedAt", order: "asc" });
    expect(rows.map((r) => r.status)).toEqual(["EXPIRED", "EXPIRED", "EXPIRED"]);
    expect(rows.every((r) => r.totalScore === 4)).toBe(true);
  });

  it("enforces the exam window and clamps the attempt to the window end", async () => {
    const future = new Date(now.getTime() + 3600_000).toISOString();
    const closing = new Date(now.getTime() + 5 * 60_000).toISOString();
    const { exam } = publishedExam(env, { startsAt: future });
    await expect(env.exams.startAttempt(exam.id, candidate())).rejects.toMatchObject({
      statusCode: 403,
      code: "EXAM_NOT_OPEN",
    });

    const { exam: e2 } = publishedExam(env, { endsAt: closing });
    const att = await env.exams.startAttempt(e2.id, candidate());
    expect(att.expiresAt).toBe(closing); // 20-minute duration clamped to the 5-minute window

    advance(10 * 60);
    await expect(env.exams.startAttempt(e2.id, candidate("late@example.com"))).rejects.toMatchObject({
      statusCode: 410,
      code: "EXAM_CLOSED",
    });
  });

  it("scopes exams to their owner (IDOR) while admins see everything", async () => {
    const { exam } = publishedExam(env);
    expect(() => env.exams.getExam(env.bob, exam.id)).toThrowError(expect.objectContaining({ statusCode: 404 }));
    expect(() => env.exams.updateExam(env.bob, exam.id, { title: "hijack" })).toThrowError(
      expect.objectContaining({ statusCode: 404 })
    );
    await expect(env.exams.listAttempts(env.bob, exam.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(env.exams.listExams(env.bob)).toHaveLength(0);
    expect(env.exams.listExams(env.alice)).toHaveLength(1);
    expect(env.exams.listExams(env.admin)).toHaveLength(1);
    expect(env.exams.getExam(env.admin, exam.id).exam.id).toBe(exam.id);
  });

  it("exports CSV results with formula injection neutralised and writes audit entries", async () => {
    const { exam, q1 } = publishedExam(env);
    const att = await env.exams.startAttempt(exam.id, { ...candidate(), name: "=SUM(1+1)" });
    await env.exams.submitAttempt(att.sessionId, att.sessionToken, "MANUAL", {
      answers: [{ questionId: q1.id, response: { selected: "b" } }],
    });
    const csv = await env.exams.exportCsv(env.alice, exam.id);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("candidateEmail");
    expect(lines[1]).toContain("'=SUM(1+1)");
    expect(env.access.listAudit(env.admin).map((e) => e.action)).toEqual(
      expect.arrayContaining(["EXAM_CREATED", "EXAM_PUBLISHED", "RESULTS_EXPORTED"])
    );
  });

  it("never exposes hidden coding test cases to candidates", async () => {
    const exam = env.exams.createExam(env.alice, examBody({ proctoring: { cameraRequired: false } }));
    env.exams.addQuestion(env.alice, exam.id, {
      type: "CODING", prompt: "Add two numbers", marks: 5,
      config: {
        languages: ["python"],
        testCases: [
          { id: "t1", input: "1 2", expectedOutput: "3", visible: true, marks: 2 },
          { id: "t2", input: "SECRET-IN", expectedOutput: "SECRET-OUT", visible: false, marks: 3 },
        ],
      },
    });
    env.exams.publishExam(env.alice, exam.id);
    const att = await env.exams.startAttempt(exam.id, { name: "Dev", email: "d@example.com", consent: true, screenGranted: true });
    const view = JSON.stringify(await env.exams.getAttemptView(att.sessionId, att.sessionToken));
    expect(view).toContain("1 2");
    expect(view).not.toContain("SECRET");
  });
});

describe("authentication and role-based access", () => {
  let env: Env;
  beforeEach(() => {
    now = new Date("2026-12-12T10:00:00.000Z");
    env = makeEnv();
  });

  it("locks an account after repeated failures and expires sessions", () => {
    for (let i = 0; i < 5; i++) {
      expect(() => env.access.login("alice@example.com", "wrong-password")).toThrowError(
        expect.objectContaining({ statusCode: 401 })
      );
    }
    expect(() => env.access.login("alice@example.com", "Recruiter-Pass-1")).toThrowError(
      expect.objectContaining({ statusCode: 429 })
    );

    const { token } = env.access.login("bob@example.com", "Recruiter-Pass-1");
    expect(env.access.authenticate(token)?.email).toBe("bob@example.com");
    advance(9 * 3600);
    expect(env.access.authenticate(token)).toBeNull();
    env.access.logout(token);
  });

  it("only admins can create users or read the full audit log", () => {
    expect(() =>
      env.access.createUser(env.alice, { email: "x@example.com", name: "x", password: "Password-1234", role: "admin" })
    ).toThrowError(expect.objectContaining({ statusCode: 403 }));
    expect(() => env.access.listAudit(env.alice)).toThrowError(expect.objectContaining({ statusCode: 403 }));
    expect(() =>
      env.access.createUser(env.admin, { email: "weak@example.com", name: "w", password: "short", role: "recruiter" })
    ).toThrowError(expect.objectContaining({ code: "WEAK_PASSWORD" }));
  });

  it("guards HTTP routes by session cookie and role", async () => {
    const { GET: listExams } = await import("@/app/api/exams/route");
    const { POST: createUser } = await import("@/app/api/users/route");
    const { GET: reviewerList } = await import("@/app/api/reviewer/sessions/route");
    vi.spyOn(container, "getAccessService").mockReturnValue(env.access);
    vi.spyOn(container, "getExamService").mockReturnValue(env.exams);

    const req = (url: string, method: string, token?: string, body?: unknown) =>
      new NextRequest(url, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { cookie: `${USER_COOKIE_NAME}=${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });

    expect((await listExams(req("http://x/api/exams", "GET"), undefined)).status).toBe(401);
    const recruiter = env.access.login("alice@example.com", "Recruiter-Pass-1").token;
    expect((await listExams(req("http://x/api/exams", "GET", recruiter), undefined)).status).toBe(200);
    expect(
      (await createUser(req("http://x/api/users", "POST", recruiter, { email: "n@example.com", password: "Password-1234" }), undefined)).status
    ).toBe(403);
    const admin = env.access.login("admin@example.com", "Admin-Password-1").token;
    expect(
      (await createUser(req("http://x/api/users", "POST", admin, { email: "n@example.com", password: "Password-1234", role: "recruiter" }), undefined)).status
    ).toBe(201);

    // proctoring evidence APIs accept a recruiter session but reject anonymous callers
    expect((await reviewerList(req("http://x/api/reviewer/sessions", "GET"))).status).toBe(401);
    vi.restoreAllMocks();
  });
});

describe("exam monitoring",()=>{
  it("counts hidden episodes once and finalizes only at the configured limit",async()=>{
    const env=makeEnv();
    const {exam}=publishedExam(env,{proctoring:{cameraRequired:false,tabSwitch:{autoSubmit:true,maxViolations:2}}});
    const {sessionId:id,sessionToken:token}=await env.exams.startAttempt(exam.id,candidate());
    const send=(kind:string)=>env.exams.monitorAttempt(id,token,{kind});
    await expect(send("BLUR")).resolves.toMatchObject({count:0,submitted:false});
    await expect(send("HIDDEN")).resolves.toMatchObject({count:1,submitted:false});
    advance(1);
    await expect(send("HIDDEN")).resolves.toMatchObject({count:1,accepted:false});
    advance(4);
    await expect(send("HIDDEN")).resolves.toMatchObject({count:2,submitted:true});
    await expect(send("COPY")).rejects.toMatchObject({statusCode:409});
    expect((await env.exams.getAttemptView(id,token)).status).toBe("SUBMITTED");
  });

  it("scopes reviews, audits decisions, recalculates risk and deletes evidence",async()=>{
    const env=makeEnv();
    const {exam}=publishedExam(env);
    const {sessionId:id,sessionToken:token}=await env.exams.startAttempt(exam.id,candidate());
    await env.exams.monitorAttempt(id,token,{kind:"HIDDEN"});
    expect(()=>env.exams.evidence(env.bob,id)).toThrow();
    const timeline=env.exams.evidence(env.alice,id);
    expect(timeline.riskScore).toBe(10);
    expect(timeline.events[0]).toMatchObject({valid:true,created:now.toISOString()});
    const eventId=Reflect.get(timeline.events[0],"id");
    const review=(decision:string)=>env.exams.evidence(env.alice,id,{id:eventId,decision,notes:"Context"});
    expect(review("Dismiss").riskScore).toBe(0);
    expect(review("Needs follow-up").riskScore).toBe(10);
    expect(review("Confirm").events[0]).toMatchObject({decision:"Confirm",notes:"Context"});
    expect(()=>review("Delete")).toThrow();
    await env.exams.submitAttempt(id,token,"MANUAL");
    expect(review("Delete").events).toHaveLength(0);
    expect(env.access.listAudit(env.admin,id).filter(a=>a.action==="EVIDENCE_REVIEW")).toHaveLength(4);
  });

  it("rejects forged metadata and corrupt images, verifies JPEGs and purges on expiry",async()=>{
    const env=makeEnv();
    const {exam}=publishedExam(env,{proctoring:{retentionDays:1}});
    const {sessionId:id,sessionToken:token}=await env.exams.startAttempt(exam.id,candidate());
    const send=(body:object)=>env.exams.monitorAttempt(id,token,{kind:"PASTE",...body});
    await expect(env.exams.monitorAttempt(id,"wrong",{kind:"COPY"})).rejects.toMatchObject({statusCode:401});
    await expect(send({confidence:1})).rejects.toMatchObject({statusCode:400});
    await expect(send({snapshot:"data:image/jpeg;base64,AAAA"})).rejects.toMatchObject({statusCode:400});
    const sharp=(await import("sharp")).default;
    const jpeg=await sharp({create:{width:16,height:16,channels:3,background:"red"}}).jpeg().toBuffer();
    await send({snapshot:"data:image/jpeg;base64,"+jpeg.toString("base64")});
    expect(env.exams.evidence(env.admin,id).events[0]).toMatchObject({valid:true,snapshot:expect.stringMatching(/^data:image\/jpeg/)});
    advance(86400);
    expect(env.exams.evidence(env.admin,id).events).toHaveLength(0);
  });
});

it("enforces server vision thresholds, reviewer scope and a per-attempt gaze exemption",async()=>{
  const env=makeEnv();
  const {exam}=publishedExam(env,{proctoring:{phone:{enabled:false},face:{sustainedSeconds:2},gaze:{sustainedSeconds:1}}});
  const {sessionId:id,sessionToken:token}=await env.exams.startAttempt(exam.id,candidate());
  const sharp=(await import("sharp")).default;
  const image=await sharp({create:{width:16,height:16,channels:3,background:"gray"}}).jpeg().toBuffer();
  const snapshot="data:image/jpeg;base64,"+image.toString("base64");
  const frame={snapshot,faces:2,face:null,hands:[],delta:null};
  const send=(sample:unknown)=>env.exams.visionAttempt(id,token,sample);
  await expect(env.exams.monitorAttempt(id,token,{kind:"PHONE_HIGH",snapshot})).rejects.toMatchObject({statusCode:400});
  await expect(send({...frame,confidence:1})).rejects.toMatchObject({statusCode:400});
  expect(env.exams.evidence(env.alice,id).health).toBeNull();
  await send(frame);
  expect(env.exams.evidence(env.alice,id).health).toMatchObject({samples:1,faceState:"active",phoneState:"off"});
  await expect(send(frame)).rejects.toMatchObject({statusCode:429});
  advance(1);await send(frame);
  expect(env.exams.evidence(env.alice,id).events).toHaveLength(0);
  advance(1);
  await expect(send(frame)).resolves.toMatchObject({saved:["MULTIPLE_FACES"]});
  expect(env.exams.evidence(env.alice,id,undefined,true)).toMatchObject({health:{samples:3},events:[],evidenceCount:1});
  expect(()=>env.exams.evidence(env.bob,id,{disableGaze:true})).toThrow();
  env.exams.evidence(env.alice,id,{disableGaze:true});
  expect((await env.exams.getAttemptView(id,token)).exam.proctoring.gaze.enabled).toBe(false);
  for(let i=0;i<4;i++){advance(1);await send({...frame,faces:1,delta:{yaw:0,pitch:0,roll:0,iris:.3}})}
  expect(env.exams.evidence(env.alice,id).events).toMatchObject([{kind:"MULTIPLE_FACES",valid:true}]);
  expect((await env.exams.getAttemptView(id,token)).status).toBe("IN_PROGRESS");
  await env.exams.submitAttempt(id,token,"MANUAL");
  expect(env.exams.evidence(env.alice,id).health?.samples).toBe(7);
  advance(30*86400);
  expect(env.exams.evidence(env.alice,id).health).toBeNull();
});

it("keeps standard and invited attempts in one scoped evidence index",async()=>{
  const env=makeEnv();
  const id=env.exams.ensureStandardExam();
  expect(env.exams.ensureStandardExam()).toBe(id);
  expect(env.exams.publicExamInfo(id)).toMatchObject({questionCount:1,durationMinutes:15,proctoring:{fullscreenRequired:true}});
  await expect(env.exams.startAttempt(id,{...candidate(),screenGranted:false})).rejects.toMatchObject({code:"SCREEN_REQUIRED"});
  const normal=await env.exams.startAttempt(id,{...candidate(),screenGranted:true});
  const {exam}=publishedExam(env);
  const shared=await env.exams.startAttempt(exam.id,candidate());
  for(const entry of [normal,shared]){
    await env.exams.monitorAttempt(entry.sessionId,entry.sessionToken,{kind:"COPY"});
    expect(env.exams.evidence(env.alice,entry.sessionId).events).toEqual(env.exams.evidence(env.admin,entry.sessionId).events);
  }
  expect(env.exams.evidenceIndex(env.alice)).toHaveLength(2);
  expect(env.exams.evidenceIndex(env.bob)).toMatchObject([{sessionId:normal.sessionId,examId:id}]);
  expect(()=>env.exams.evidence(env.bob,shared.sessionId)).toThrow();
  const normalEvent=env.exams.evidence(env.alice,normal.sessionId).events[0];
  expect(normalEvent).toMatchObject({examId:id,sessionId:normal.sessionId});
  expect(()=>env.exams.evidence(env.alice,normal.sessionId,{decision:"Delete",id:Reflect.get(normalEvent,"id")})).toThrow();
});
