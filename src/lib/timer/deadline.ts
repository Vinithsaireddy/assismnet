export const DEFAULT_DURATION_SECONDS = 900; // 15 minutes
export const DEFAULT_GRACE_SECONDS = 30; // 30-second network latency grace window

export function getAssessmentDurationSeconds(): number {
  const envVal = Number(process.env.ASSESSMENT_DURATION_SECONDS);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_DURATION_SECONDS;
}

export function getSubmissionGraceSeconds(): number {
  const envVal = Number(process.env.SUBMISSION_GRACE_SECONDS);
  return Number.isFinite(envVal) && envVal >= 0 ? envVal : DEFAULT_GRACE_SECONDS;
}

/**
 * Calculates the authoritative server expiration timestamp from a start time.
 */
export function calculateExpirationTime(
  startedAt: Date,
  durationSeconds: number = getAssessmentDurationSeconds()
): Date {
  return new Date(startedAt.getTime() + durationSeconds * 1000);
}

/**
 * Calculates remaining seconds based on an authoritative expiresAt timestamp and reference time.
 * Never returns negative values.
 */
export function calculateRemainingSeconds(
  expiresAt: Date | string,
  now: Date = new Date()
): number {
  const expMs = typeof expiresAt === "string" ? Date.parse(expiresAt) : expiresAt.getTime();
  if (Number.isNaN(expMs)) return 0;
  const diffMs = expMs - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

/**
 * Formats remaining seconds into strict MM:SS display format.
 */
export function formatCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.floor(remainingSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export interface DeadlineEvaluation {
  isWithinStandardWindow: boolean;
  isWithinGraceWindow: boolean;
  isHardExpired: boolean;
  secondsPastExpiration: number;
}

/**
 * Evaluates a server-side request timestamp against the session's authoritative expiresAt deadline.
 * - Within standard window: now <= expiresAt
 * - Within grace window: expiresAt < now <= expiresAt + graceSeconds (allows in-flight auto-submit at 00:00)
 * - Hard expired: now > expiresAt + graceSeconds (rejects late submissions with 410 Gone)
 */
export function evaluateSubmissionDeadline(
  expiresAt: Date,
  now: Date = new Date(),
  graceSeconds: number = getSubmissionGraceSeconds()
): DeadlineEvaluation {
  const diffMs = now.getTime() - expiresAt.getTime();
  const secondsPastExpiration = diffMs / 1000;

  if (diffMs <= 0) {
    return {
      isWithinStandardWindow: true,
      isWithinGraceWindow: true,
      isHardExpired: false,
      secondsPastExpiration: Math.min(0, secondsPastExpiration),
    };
  }

  const withinGrace = diffMs <= graceSeconds * 1000;
  return {
    isWithinStandardWindow: false,
    isWithinGraceWindow: withinGrace,
    isHardExpired: !withinGrace,
    secondsPastExpiration,
  };
}
