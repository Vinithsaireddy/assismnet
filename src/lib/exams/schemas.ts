import { z } from "zod";
import { proctoringConfigSchema } from "@/config/proctoring";
import type { QuestionConfig, QuestionType } from "@/types/exam";

const isoOrNull = z
  .string()
  .nullable()
  .optional()
  .refine((v) => v == null || v === "" || !Number.isNaN(Date.parse(v)), {
    message: "Must be a valid ISO date-time",
  })
  .transform((v) => (v ? new Date(v).toISOString() : null));

export const examInputSchema = z
  .object({
    title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
    description: z.string().trim().max(2000).default(""),
    instructions: z.string().trim().max(5000).default(""),
    durationMinutes: z
      .number()
      .int("Duration must be a whole number of minutes")
      .min(1)
      .max(600),
    startsAt: isoOrNull,
    endsAt: isoOrNull,
    passingType: z.enum(["PERCENT", "MARKS"]).default("PERCENT"),
    passingValue: z.number().positive("Passing value must be greater than 0"),
    negativeMarking: z.boolean().default(false),
    negativeMarkFraction: z.number().min(0).max(1).default(0.25),
    shuffleQuestions: z.boolean().default(false),
    shuffleOptions: z.boolean().default(false),
    proctoring: proctoringConfigSchema,
  })
  .superRefine((v, ctx) => {
    if (v.passingType === "PERCENT" && v.passingValue > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["passingValue"],
        message: "Percentage passing value cannot exceed 100",
      });
    }
    if (v.startsAt && v.endsAt && Date.parse(v.endsAt) <= Date.parse(v.startsAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "End of window must be after the start",
      });
    }
  });

export type ExamInput = z.infer<typeof examInputSchema>;

const optionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  text: z.string().trim().min(1, "Option text is required").max(500),
  isCorrect: z.boolean(),
});

const uniqueIds = (items: { id: string }[]) =>
  new Set(items.map((i) => i.id)).size === items.length;

const mcqSingleConfig = z
  .object({ options: z.array(optionSchema).min(2).max(10) })
  .superRefine((c, ctx) => {
    if (!uniqueIds(c.options))
      ctx.addIssue({ code: "custom", message: "Option ids must be unique" });
    if (c.options.filter((o) => o.isCorrect).length !== 1)
      ctx.addIssue({
        code: "custom",
        message: "Single-answer MCQ needs exactly one correct option",
      });
  });

const mcqMultiConfig = z
  .object({
    options: z.array(optionSchema).min(2).max(10),
    scoring: z.enum(["ALL_OR_NOTHING", "PARTIAL"]).default("ALL_OR_NOTHING"),
  })
  .superRefine((c, ctx) => {
    if (!uniqueIds(c.options))
      ctx.addIssue({ code: "custom", message: "Option ids must be unique" });
    if (c.options.filter((o) => o.isCorrect).length < 1)
      ctx.addIssue({
        code: "custom",
        message: "Multiple-answer MCQ needs at least one correct option",
      });
  });

const descriptiveConfig = z.object({
  rubric: z.string().trim().max(3000).default(""),
  maxWords: z.number().int().min(1).max(5000).nullable().default(null),
});

const codingConfig = z.object({
  languages: z.array(z.enum(["python", "javascript", "java"])).min(1),
  testCases: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        input: z.string().max(10_000),
        expectedOutput: z.string().max(10_000),
        visible: z.boolean(),
        marks: z.number().min(0),
      })
    )
    .min(1, "At least one test case is required")
    .max(50),
  timeLimitMs: z.number().int().min(100).max(30_000).default(2000),
  memoryLimitMb: z.number().int().min(16).max(1024).default(256),
  starterCode: z
    .object({
      python: z.string().max(10_000).optional(),
      javascript: z.string().max(10_000).optional(),
      java: z.string().max(10_000).optional(),
    })
    .default({}),
});

const questionBase = z.object({
  prompt: z.string().trim().min(3, "Question text is required").max(8000),
  marks: z.number().positive("Marks must be greater than 0").max(1000),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  explanation: z.string().trim().max(3000).nullable().optional(),
});

export const questionInputSchema = questionBase.extend({
  type: z.enum(["MCQ_SINGLE", "MCQ_MULTI", "DESCRIPTIVE", "CODING"]),
  config: z.unknown(),
});

export interface ValidatedQuestion {
  type: QuestionType;
  prompt: string;
  marks: number;
  difficulty: "EASY" | "MEDIUM" | "HARD";
  tags: string[];
  explanation: string | null;
  config: QuestionConfig;
}

export function validateQuestionInput(
  input: unknown
):
  | { ok: true; data: ValidatedQuestion }
  | { ok: false; message: string; details: unknown } {
  const base = questionInputSchema.safeParse(input);
  if (!base.success) {
    return {
      ok: false,
      message: base.error.issues[0]?.message ?? "Invalid question",
      details: base.error.flatten(),
    };
  }
  const { type, config, ...rest } = base.data;

  const schemaByType = {
    MCQ_SINGLE: mcqSingleConfig,
    MCQ_MULTI: mcqMultiConfig,
    DESCRIPTIVE: descriptiveConfig,
    CODING: codingConfig,
  } as const;

  const parsed = schemaByType[type].safeParse(config);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid question configuration",
      details: parsed.error.flatten(),
    };
  }

  if (type === "CODING") {
    const cfg = parsed.data as z.infer<typeof codingConfig>;
    const total = cfg.testCases.reduce((s, t) => s + t.marks, 0);
    if (Math.abs(total - rest.marks) > 0.001) {
      return {
        ok: false,
        message: `Per-test-case marks (${total}) must add up to the question marks (${rest.marks})`,
        details: null,
      };
    }
  }

  return {
    ok: true,
    data: {
      type,
      prompt: rest.prompt,
      marks: rest.marks,
      difficulty: rest.difficulty,
      tags: rest.tags,
      explanation: rest.explanation ?? null,
      config: parsed.data as QuestionConfig,
    },
  };
}

// ---- Candidate answer payloads (validated per question type) -------------------------

export const answerResponseSchemas = {
  MCQ_SINGLE: z.object({ selected: z.string().max(40).nullable() }),
  MCQ_MULTI: z.object({ selected: z.array(z.string().max(40)).max(10) }),
  DESCRIPTIVE: z.object({ text: z.string().max(20_000) }),
  CODING: z.object({
    language: z.enum(["python", "javascript", "java"]),
    code: z.string().max(100_000),
  }),
} as const;

export const saveAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        response: z.unknown(),
      })
    )
    .min(1)
    .max(100),
});

export const startAttemptSchema = z.object({
  screenGranted:z.boolean().optional(),
  name: z.string().trim().min(2, "Full name must be at least 2 characters").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, "Please enter a valid email address")
    .max(254),
  consent: z.literal(true, {
    errorMap: () => ({ message: "Consent is required to start the exam" }),
  }),
  cameraCheck: z
    .object({
      brightness: z.number().nullable().optional(),
      contrast: z.number().nullable().optional(),
      faceCheck: z.enum(["PASSED", "FAILED", "UNAVAILABLE", "SKIPPED"]),
      capturedAt: z.string().optional(),
    })
    .nullable()
    .optional(),
});
