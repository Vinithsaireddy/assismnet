import crypto from "crypto";

export const REVIEWER_COOKIE_NAME = "proctor_reviewer_auth";

export function getExpectedReviewerPasscode(): string {
  return process.env.REVIEWER_PASSCODE || "proctor-admin-2026";
}

/**
 * Generates a deterministic HMAC token for the reviewer cookie so raw passcodes aren't stored directly in cookies.
 */
export function deriveReviewerSessionCookie(passcode: string): string {
  return crypto
    .createHmac("sha256", "proctored-assessment-reviewer-salt-v1")
    .update(passcode)
    .digest("hex");
}

export function verifyReviewerPasscode(inputPasscode: string): boolean {
  if (!inputPasscode || typeof inputPasscode !== "string") {
    return false;
  }
  const expected = getExpectedReviewerPasscode();
  const inputBuf = Buffer.from(inputPasscode);
  const expectedBuf = Buffer.from(expected);
  if (inputBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(inputBuf, expectedBuf);
}

export function verifyReviewerAuthHeaderOrCookie(
  authHeader: string | null,
  cookieValue: string | undefined
): boolean {
  const expectedPasscode = getExpectedReviewerPasscode();
  const expectedCookieToken = deriveReviewerSessionCookie(expectedPasscode);

  if (cookieValue && cookieValue.length === expectedCookieToken.length) {
    if (
      crypto.timingSafeEqual(
        Buffer.from(cookieValue),
        Buffer.from(expectedCookieToken)
      )
    ) {
      return true;
    }
  }

  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (verifyReviewerPasscode(token)) {
      return true;
    }
    if (
      token.length === expectedCookieToken.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expectedCookieToken))
    ) {
      return true;
    }
  }

  return false;
}
