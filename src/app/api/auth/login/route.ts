import { NextRequest, NextResponse } from "next/server";
import { apiHandler } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { ServiceError } from "@/services/assessmentService";
import { USER_COOKIE_NAME } from "@/services/accessService";
import { getAccessService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest) => {
  const body = await parseBoundedJson<{ email?: unknown; password?: unknown }>(req);
  if (typeof body.email !== "string" || typeof body.password !== "string")
    throw new ServiceError(400, "VALIDATION_ERROR", "Email and password are required");
  const { token, user } = getAccessService().login(body.email, body.password);
  const res = NextResponse.json({ user }, { status: 200 });
  res.cookies.set(USER_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return res;
});
