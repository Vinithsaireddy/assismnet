import { NextRequest, NextResponse } from "next/server";
import { apiHandler } from "@/lib/api/guard";
import { USER_COOKIE_NAME } from "@/services/accessService";
import { getAccessService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest) => {
  getAccessService().logout(req.cookies.get(USER_COOKIE_NAME)?.value ?? "");
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(USER_COOKIE_NAME);
  return res;
});
