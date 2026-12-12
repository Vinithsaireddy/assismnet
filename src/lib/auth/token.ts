import crypto from "crypto";

/**
 * Generates a cryptographically secure random 256-bit token encoded as URL-safe hex.
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Produces a SHA-256 hash of a session token so plaintext tokens are never stored in the database.
 */
export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Constant-time comparison between a raw candidate token and a stored SHA-256 hash.
 */
export function verifySessionToken(rawToken: string, storedHash: string): boolean {
  if (!rawToken || !storedHash || typeof rawToken !== "string") {
    return false;
  }
  const computedHash = hashSessionToken(rawToken);
  if (computedHash.length !== storedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(computedHash, "utf8"),
    Buffer.from(storedHash, "utf8")
  );
}
