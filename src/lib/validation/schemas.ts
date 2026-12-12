import { z } from "zod";

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const startSessionSchema = z.object({
  name: z
    .string({ required_error: "Full name is required" })
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(120, "Full name must not exceed 120 characters"),
  email: z
    .string({ required_error: "Email address is required" })
    .trim()
    .toLowerCase()
    .regex(EMAIL_REGEX, "Please enter a valid email address")
    .max(254, "Email address is too long"),
  webcamConsent: z.literal(true, {
    errorMap: () => ({
      message: "Webcam monitoring consent is mandatory to begin the assessment",
    }),
  }),
  screenConsent: z.literal(true, {
    errorMap: () => ({
      message: "Screen and focus monitoring consent is mandatory to begin the assessment",
    }),
  }),
});

export const supportedLanguageSchema = z.enum(["python", "javascript", "java"], {
  errorMap: () => ({
    message: "Language must be one of: python, javascript, java",
  }),
});

export const integrityEventTypeSchema = z.enum([
  "integrity_blur",
  "integrity_focus",
  "clipboard_paste",
  "snapshot",
]);

export const telemetryEventItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(6, "Event ID must be at least 6 characters")
    .max(128, "Event ID must not exceed 128 characters"),
  eventType: integrityEventTypeSchema,
  clientTimestamp: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Invalid ISO timestamp format",
    }),
  metadata: z
    .record(z.unknown())
    .optional()
    .default({})
    .refine(
      (meta) => {
        // Privacy guard: reject if clipboard text/content fields were accidentally included
        const forbiddenKeys = [
          "clipboardText",
          "pastedText",
          "pastedContent",
          "clipboardContent",
          "rawText",
        ];
        return !Object.keys(meta).some((k) => forbiddenKeys.includes(k));
      },
      {
        message:
          "Privacy violation: telemetry metadata must never contain raw clipboard text",
      }
    ),
});

export const batchTelemetrySchema = z.object({
  sessionId: z.string().trim().min(1, "Session ID is required"),
  sessionToken: z.string().trim().min(16, "Valid session token is required"),
  events: z
    .array(telemetryEventItemSchema)
    .min(1, "At least one event is required")
    .max(100, "Cannot process more than 100 telemetry events in a single batch"),
});

export const submitSessionSchema = z.object({
  sessionId: z.string().trim().min(1, "Session ID is required"),
  sessionToken: z.string().trim().min(16, "Valid session token is required"),
  submittedCode: z
    .string({ required_error: "Submitted code must be a string" })
    .max(100_000, "Submitted code exceeds maximum payload size of 100KB"),
  language: supportedLanguageSchema,
  submissionSource: z
    .enum(["MANUAL", "AUTO_EXPIRATION", "AUTO_VIOLATION"])
    .optional()
    .default("MANUAL"),
  metadata: z.record(z.unknown()).optional(),
});

export function validateEmail(email: string): boolean {
  if (!email || typeof email !== "string") return false;
  return EMAIL_REGEX.test(email.trim());
}

export function validateCandidateInput(input: unknown) {
  return startSessionSchema.safeParse(input);
}

export function validateTelemetryBatch(input: unknown) {
  return batchTelemetrySchema.safeParse(input);
}

export function validateSubmissionInput(input: unknown) {
  return submitSessionSchema.safeParse(input);
}
