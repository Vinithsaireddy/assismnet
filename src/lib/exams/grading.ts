import type {
  AnswerRecord,
  ExamRecord,
  GradeState,
  McqMultiConfig,
  McqSingleConfig,
  QuestionRecord,
} from "@/types/exam";

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface NegativeMarkingPolicy {
  enabled: boolean;
  fraction: number;
}

export interface AutoGradeResult {
  awarded: number | null;
  state: GradeState;
}

function selectedIds(response: unknown): string[] {
  if (response && typeof response === "object") {
    const sel = (response as { selected?: unknown }).selected;
    if (Array.isArray(sel))
      return sel.filter((x): x is string => typeof x === "string");
    if (typeof sel === "string") return [sel];
  }
  return [];
}

/**
 * Pure grading for one question.
 * - MCQ_SINGLE: full marks if correct; wrong => -marks*fraction when negative marking is on; blank => 0.
 * - MCQ_MULTI: ALL_OR_NOTHING (exact set match; negative marking applies to wrong, non-empty answers)
 *   or PARTIAL (max(0, correctSelected - wrongSelected) / totalCorrect * marks; no negative marking).
 * - DESCRIPTIVE: manual (awarded = null) unless blank.
 * - CODING: awaiting the Phase 5 sandbox (awarded = null) unless blank.
 */
export function gradeQuestion(
  question: QuestionRecord,
  response: unknown,
  policy: NegativeMarkingPolicy
): AutoGradeResult {
  switch (question.type) {
    case "MCQ_SINGLE": {
      const cfg = question.config as McqSingleConfig;
      const valid = new Set(cfg.options.map((o) => o.id));
      const chosen = selectedIds(response).filter((id) => valid.has(id))[0];
      if (!chosen) return { awarded: 0, state: "UNANSWERED" };
      const correct = cfg.options.find((o) => o.isCorrect)?.id;
      if (chosen === correct)
        return { awarded: round2(question.marks), state: "AUTO_GRADED" };
      return {
        awarded: policy.enabled
          ? -round2(question.marks * policy.fraction)
          : 0,
        state: "AUTO_GRADED",
      };
    }
    case "MCQ_MULTI": {
      const cfg = question.config as McqMultiConfig;
      const valid = new Set(cfg.options.map((o) => o.id));
      const chosen = new Set(selectedIds(response).filter((id) => valid.has(id)));
      if (chosen.size === 0) return { awarded: 0, state: "UNANSWERED" };
      const correctIds = cfg.options.filter((o) => o.isCorrect).map((o) => o.id);
      const correctSelected = correctIds.filter((id) => chosen.has(id)).length;
      const wrongSelected = chosen.size - correctSelected;
      if (cfg.scoring === "PARTIAL") {
        const ratio = Math.max(0, correctSelected - wrongSelected) / correctIds.length;
        return { awarded: round2(question.marks * ratio), state: "AUTO_GRADED" };
      }
      const exact =
        correctSelected === correctIds.length && wrongSelected === 0;
      if (exact) return { awarded: round2(question.marks), state: "AUTO_GRADED" };
      return {
        awarded: policy.enabled ? -round2(question.marks * policy.fraction) : 0,
        state: "AUTO_GRADED",
      };
    }
    case "DESCRIPTIVE": {
      const text =
        response && typeof response === "object"
          ? String((response as { text?: unknown }).text ?? "").trim()
          : "";
      return text
        ? { awarded: null, state: "NEEDS_MANUAL" }
        : { awarded: 0, state: "UNANSWERED" };
    }
    case "CODING": {
      const code =
        response && typeof response === "object"
          ? String((response as { code?: unknown }).code ?? "").trim()
          : "";
      return code
        ? { awarded: null, state: "PENDING_SANDBOX" }
        : { awarded: 0, state: "UNANSWERED" };
    }
  }
}

export interface AttemptResult {
  totalScore: number;
  maxScore: number;
  percent: number;
  pendingCount: number;
  gradingStatus: "GRADED" | "PENDING_REVIEW";
  passed: boolean | null;
}

/**
 * Totals use the awarded marks per answer. Questions with no awarded value yet
 * (manual / sandbox) keep the attempt in PENDING_REVIEW and `passed` null.
 * The total is clamped at 0 so negative marking can never produce a negative score.
 */
export function computeAttemptResult(
  exam: Pick<ExamRecord, "passingType" | "passingValue">,
  questions: QuestionRecord[],
  answers: Pick<AnswerRecord, "questionId" | "awardedMarks">[]
): AttemptResult {
  const byQuestion = new Map(answers.map((a) => [a.questionId, a.awardedMarks]));
  let total = 0;
  let pending = 0;
  for (const q of questions) {
    const awarded = byQuestion.get(q.id);
    if (awarded === null || awarded === undefined) pending += 1;
    else total += awarded;
  }
  const maxScore = round2(questions.reduce((s, q) => s + q.marks, 0));
  const totalScore = Math.max(0, round2(total));
  const percent = maxScore > 0 ? round2((totalScore / maxScore) * 100) : 0;
  const gradingStatus = pending > 0 ? "PENDING_REVIEW" : "GRADED";
  const passed =
    pending > 0
      ? null
      : exam.passingType === "PERCENT"
      ? percent >= exam.passingValue
      : totalScore >= exam.passingValue;
  return { totalScore, maxScore, percent, pendingCount: pending, gradingStatus, passed };
}

// ---- Deterministic shuffling (per attempt seed) ---------------------------------------

function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  const rand = mulberry32(hashSeed(seed));
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Neutralise spreadsheet formula injection in exported CSV cells. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
