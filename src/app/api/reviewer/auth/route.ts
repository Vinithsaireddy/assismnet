import { NextRequest, NextResponse } from "next/server";
import {
  assertReviewerAuthorized,
  handleApiError,
  parseBoundedJson,
} from "@/lib/api/http";
import {
  deriveReviewerSessionCookie,
  REVIEWER_COOKIE_NAME,
  verifyReviewerPasscode,
} from "@/lib/auth/reviewer";
import { ServiceError } from "@/services/assessmentService";

export async function GET(req: NextRequest) {
  try {
    assertReviewerAuthorized(req);
    return NextResponse.json({ authenticated: true }, { status: 200 });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await parseBoundedJson<{ passcode?: unknown }>(req);
    const passcode = typeof body.passcode === "string" ? body.passcode.trim() : "";

    if (!verifyReviewerPasscode(passcode)) {
      throw new ServiceError(
        401,
        "INVALID_PASSCODE",
        "Invalid reviewer passcode. Check REVIEWER_PASSCODE in .env"
      );
    }

    const cookieToken = deriveReviewerSessionCookie(passcode);
    const res = NextResponse.json({ authenticated: true }, { status: 200 });
    res.cookies.set(REVIEWER_COOKIE_NAME, cookieToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 8, // 8 hours
    });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false }, { status: 200 });
  res.cookies.delete(REVIEWER_COOKIE_NAME);
  return res;
}
