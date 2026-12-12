import { describe, it, expect } from "vitest";
import {
  computeAttemptResult,
  csvCell,
  gradeQuestion,
  seededShuffle,
} from "@/lib/exams/grading";
import { examInputSchema, validateQuestionInput } from "@/lib/exams/schemas";
import { DEFAULT_PROCTORING_CONFIG } from "@/config/proctoring";
import { hashPassword, verifyPassword } from "@/services/accessService";
import type { QuestionRecord } from "@/types/exam";

const NO_NEG = { enabled: false, fraction: 0.25 };
const NEG = { enabled: true, fraction: 0.25 };

function mcq(type: "MCQ_SINGLE" | "MCQ_MULTI", correct: string[], extra = {}): QuestionRecord {
  return {
    id: "q1",
    examId: "e1",
    position: 1,
    type,
    prompt: "p",
    marks: 4,
    difficulty: "EASY",
    tags: [],
    explanation: null,
    config: {
      options: ["a", "b", "c", "d"].map((id) => ({ id, text: id, isCorrect: correct.includes(id) })),
      ...extra,
    },
    createdAt: "",
    updatedAt: "",
  };
}

describe("grading engine", () => {
  it("grades single-answer MCQ: correct, wrong, blank, with and without negative marking", () => {
    const q = mcq("MCQ_SINGLE", ["b"]);
    expect(gradeQuestion(q, { selected: "b" }, NEG).awarded).toBe(4);
    expect(gradeQuestion(q, { selected: "a" }, NO_NEG).awarded).toBe(0);
    expect(gradeQuestion(q, { selected: "a" }, NEG).awarded).toBe(-1);
    expect(gradeQuestion(q, { selected: null }, NEG)).toEqual({ awarded: 0, state: "UNANSWERED" });
    // unknown option ids are treated as unanswered, never as a wrong (penalised) answer
    expect(gradeQuestion(q, { selected: "zzz" }, NEG).state).toBe("UNANSWERED");
  });

  it("grades multi-answer MCQ with all-or-nothing and partial scoring", () => {
    const aon = mcq("MCQ_MULTI", ["a", "b"], { scoring: "ALL_OR_NOTHING" });
    expect(gradeQuestion(aon, { selected: ["a", "b"] }, NO_NEG).awarded).toBe(4);
    expect(gradeQuestion(aon, { selected: ["a"] }, NO_NEG).awarded).toBe(0);
    expect(gradeQuestion(aon, { selected: ["a", "c"] }, NEG).awarded).toBe(-1);

    const partial = mcq("MCQ_MULTI", ["a", "b"], { scoring: "PARTIAL" });
    expect(gradeQuestion(partial, { selected: ["a"] }, NEG).awarded).toBe(2);
    expect(gradeQuestion(partial, { selected: ["a", "b"] }, NEG).awarded).toBe(4);
    // one right, one wrong => (1-1)/2 = 0, never negative
    expect(gradeQuestion(partial, { selected: ["a", "c"] }, NEG).awarded).toBe(0);
    expect(gradeQuestion(partial, { selected: ["c", "d"] }, NEG).awarded).toBe(0);
  });

  it("leaves descriptive and coding answers for manual / sandbox grading", () => {
    const d = { ...mcq("MCQ_SINGLE", ["a"]), type: "DESCRIPTIVE" as const, config: { rubric: "", maxWords: null } };
    expect(gradeQuestion(d, { text: "my essay" }, NEG)).toEqual({ awarded: null, state: "NEEDS_MANUAL" });
    expect(gradeQuestion(d, { text: "  " }, NEG).state).toBe("UNANSWERED");
    const c = { ...d, type: "CODING" as const };
    expect(gradeQuestion(c, { language: "python", code: "print(1)" }, NEG).state).toBe("PENDING_SANDBOX");
  });

  it("computes results, clamps negatives at zero and defers pass/fail while grading is pending", () => {
    const q1 = mcq("MCQ_SINGLE", ["a"]);
    const q2 = { ...mcq("MCQ_SINGLE", ["a"]), id: "q2" };
    const percent = { passingType: "PERCENT" as const, passingValue: 50 };

    const pass = computeAttemptResult(percent, [q1, q2], [
      { questionId: "q1", awardedMarks: 4 },
      { questionId: "q2", awardedMarks: 0 },
    ]);
    expect(pass).toMatchObject({ totalScore: 4, maxScore: 8, percent: 50, passed: true, gradingStatus: "GRADED" });

    const negative = computeAttemptResult(percent, [q1], [{ questionId: "q1", awardedMarks: -1 }]);
    expect(negative.totalScore).toBe(0);
    expect(negative.passed).toBe(false);

    const pending = computeAttemptResult(percent, [q1, q2], [
      { questionId: "q1", awardedMarks: 4 },
      { questionId: "q2", awardedMarks: null },
    ]);
    expect(pending).toMatchObject({ passed: null, gradingStatus: "PENDING_REVIEW", pendingCount: 1 });

    const marks = computeAttemptResult({ passingType: "MARKS", passingValue: 5 }, [q1, q2], [
      { questionId: "q1", awardedMarks: 4 },
      { questionId: "q2", awardedMarks: 4 },
    ]);
    expect(marks.passed).toBe(true);
  });

  it("shuffles deterministically per seed without losing items", () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const a = seededShuffle(items, "seed-1");
    expect(seededShuffle(items, "seed-1")).toEqual(a);
    expect([...a].sort()).toEqual(items);
    expect(seededShuffle(items, "seed-2")).not.toEqual(a);
  });

  it("neutralises spreadsheet formula injection and quotes CSV cells", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
  });
});

describe("exam and question validation", () => {
  const base = {
    title: "Backend screen",
    durationMinutes: 30,
    passingType: "PERCENT",
    passingValue: 60,
  };

  it("applies defaults and rejects invalid passing criteria and windows", () => {
    const ok = examInputSchema.parse(base);
    expect(ok.proctoring).toEqual(DEFAULT_PROCTORING_CONFIG);
    expect(ok.negativeMarking).toBe(false);

    expect(examInputSchema.safeParse({ ...base, passingValue: 150 }).success).toBe(false);
    expect(examInputSchema.safeParse({ ...base, passingValue: 0 }).success).toBe(false);
    expect(examInputSchema.safeParse({ ...base, durationMinutes: 0 }).success).toBe(false);
    expect(
      examInputSchema.safeParse({
        ...base,
        startsAt: "2026-12-12T10:00:00Z",
        endsAt: "2026-12-12T09:00:00Z",
      }).success
    ).toBe(false);
    expect(
      examInputSchema.safeParse({
        ...base,
        proctoring: { phone: { lowThreshold: 0.9, highThreshold: 0.5 } },
      }).success
    ).toBe(false);
  });

  it("validates each question type's configuration", () => {
    const opt = (id: string, isCorrect: boolean) => ({ id, text: id, isCorrect });
    const single = (options: unknown[]) =>
      validateQuestionInput({ type: "MCQ_SINGLE", prompt: "Pick one", marks: 2, config: { options } });

    expect(single([opt("a", true), opt("b", false)]).ok).toBe(true);
    expect(single([opt("a", true), opt("b", true)]).ok).toBe(false); // two correct
    expect(single([opt("a", false), opt("b", false)]).ok).toBe(false); // none correct
    expect(single([opt("a", true), opt("a", false)]).ok).toBe(false); // duplicate ids
    expect(single([opt("a", true)]).ok).toBe(false); // too few options

    expect(
      validateQuestionInput({
        type: "MCQ_MULTI", prompt: "Pick some", marks: 2,
        config: { options: [opt("a", true), opt("b", true)], scoring: "PARTIAL" },
      }).ok
    ).toBe(true);

    const coding = (marks: number) =>
      validateQuestionInput({
        type: "CODING", prompt: "Write add()", marks,
        config: {
          languages: ["python"],
          testCases: [
            { id: "t1", input: "1 2", expectedOutput: "3", visible: true, marks: 2 },
            { id: "t2", input: "5 5", expectedOutput: "10", visible: false, marks: 3 },
          ],
        },
      });
    expect(coding(5).ok).toBe(true);
    expect(coding(4).ok).toBe(false); // per-test marks must sum to question marks
    expect(
      validateQuestionInput({ type: "MCQ_SINGLE", prompt: "x", marks: 0, config: {} }).ok
    ).toBe(false);
  });
});

describe("password hashing", () => {
  it("hashes with a per-user salt and verifies in constant time", () => {
    const h1 = hashPassword("correct horse battery");
    const h2 = hashPassword("correct horse battery");
    expect(h1).not.toBe(h2);
    expect(h1.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("correct horse battery", h1)).toBe(true);
    expect(verifyPassword("wrong password!!", h1)).toBe(false);
    expect(verifyPassword("x", "not-a-valid-hash")).toBe(false);
  });
});
