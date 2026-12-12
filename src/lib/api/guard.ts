import { NextRequest } from "next/server";
import { ServiceError } from "@/services/assessmentService";
import { USER_COOKIE_NAME } from "@/services/accessService";
import { getAccessService } from "@/services/container";
import type { Actor, UserRole } from "@/types/exam";
import { handleApiError } from "@/lib/api/http";
import {
  REVIEWER_COOKIE_NAME,
  verifyReviewerAuthHeaderOrCookie,
} from "@/lib/auth/reviewer";

export type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler so thrown ServiceErrors map to JSON error responses. */
export function apiHandler<C = unknown>(
  fn: (req: NextRequest, ctx: C) => Promise<Response>
) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      return handleApiError(err);
    }
  };
}

/** Resolves the logged-in recruiter/admin from the session cookie and enforces the allowed roles. */
export function requireUser(
  req: NextRequest,
  roles: UserRole[] = ["admin", "recruiter"]
): Actor & { name: string } {
  const token = req.cookies.get(USER_COOKIE_NAME)?.value;
  const user = getAccessService().authenticate(token);
  if (!user) throw new ServiceError(401, "UNAUTHENTICATED", "Please sign in");
  if (!roles.includes(user.role))
    throw new ServiceError(403, "FORBIDDEN", "You do not have permission for this action");
  return user;
}

export function candidateToken(req: NextRequest): string {
  const h = req.headers.get("x-session-token");
  if (h) return h.trim();
  const auth = req.headers.get("authorization");
  return auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}

/**
 * Access to proctoring evidence / audit data: a signed-in recruiter or admin, or (legacy, dev only)
 * the shared REVIEWER_PASSCODE. Set LEGACY_REVIEWER_PASSCODE_ENABLED=false to disable the passcode.
 */
export function assertAssessor(req: NextRequest): void {
  if (process.env.LEGACY_REVIEWER_PASSCODE_ENABLED !== "false") {
    const legacyOk = verifyReviewerAuthHeaderOrCookie(
      req.headers.get("authorization"),
      req.cookies.get(REVIEWER_COOKIE_NAME)?.value
    );
    if (legacyOk) return;
  }
  const token = req.cookies.get(USER_COOKIE_NAME)?.value;
  if (token && getAccessService().authenticate(token)) return;
  throw new ServiceError(
    401,
    "REVIEWER_UNAUTHORIZED",
    "Unauthorized: valid assessor credentials are required"
  );
}
