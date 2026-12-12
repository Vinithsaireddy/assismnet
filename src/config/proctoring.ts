import { z } from "zod";

/**
 * Central proctoring configuration. Every threshold and weight lives here (or in a per-exam
 * override stored in Exam.proctoring) so nothing is hardcoded in detection code.
 *
 */
export const proctoringConfigSchema = z
  .object({
    cameraRequired: z.boolean().default(true),
    micRequired: z.boolean().default(false), // permission check only; audio is never recorded
    screenShareRequired: z.boolean().default(false),
    fullscreenRequired: z.boolean().default(true),
    tabSwitch: z
      .object({
        enabled: z.boolean().default(true),
        maxViolations: z.number().int().min(1).max(20).default(3),
        autoSubmit: z.boolean().default(false),
      })
      .default({}),
    clipboard: z
      .object({
        blockExternalPaste: z.boolean().default(true),
        blockRightClick: z.boolean().default(false),
      })
      .default({}),
    face: z
      .object({
        enabled: z.boolean().default(true),
        sustainedSeconds: z.number().min(1).max(60).default(5),
      })
      .default({}),
    gaze: z
      .object({
        enabled: z.boolean().default(true),
        sustainedSeconds: z.number().min(1).max(60).default(8),
      })
      .default({}),
    phone: z
      .object({
        enabled: z.boolean().default(true),
        lowThreshold: z.number().min(0).max(1).default(0.4),
        highThreshold: z.number().min(0).max(1).default(0.75),
        sustainedSeconds: z.number().min(1).max(60).default(3),
      })
      .default({})
      .refine((p) => p.lowThreshold < p.highThreshold, {
        message: "phone.lowThreshold must be lower than phone.highThreshold",
      }),
    retentionDays: z.number().int().min(1).max(3650).default(30),
  })
  .default({});

export type ProctoringConfig = z.infer<typeof proctoringConfigSchema>;

export const DEFAULT_PROCTORING_CONFIG: ProctoringConfig =
  proctoringConfigSchema.parse({});

/** Pre-exam camera check thresholds (0-255 luma scale). */
export const CAMERA_CHECK_THRESHOLDS = {
  minBrightness: 40,
  maxBrightness: 220,
  minContrast: 12,
  sampleFrames: 6,
  sampleIntervalMs: 300,
} as const;

export const browserPolicy = {
  blurMs: 1200,
  mergeMs: 3000,
  duplicateMs: 1000,
  maxEvents: 300,
  moderate: 10,
  high: 30,
  critical: 60,
  // Confidence describes the reported signal, never intent.
  signals: {
    HIDDEN: [10, 1, "Exam page became hidden"],
    BLUR: [2, 0.6, "Window lost focus while visible"],
    FULLSCREEN_EXIT: [4, 1, "Exam left fullscreen"],
    COPY: [2, 1, "Copy attempted"],
    PASTE: [3, 1, "Paste attempted"],
    CONTEXT_MENU: [1, 1, "Context menu requested"],
    MULTIPLE_DISPLAYS: [2, 0.8, "Browser reports an extended display"],
    SCREEN_LOST: [0, 1, "Screen sharing interrupted"],
    CAMERA_LOST: [0, 1, "Camera stream unavailable"],
  },
} as const;
export type Signal = keyof typeof browserPolicy.signals;
