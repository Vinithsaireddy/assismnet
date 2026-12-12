import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser } from "@/lib/api/guard";

export const GET = apiHandler(async (req: NextRequest) => {
  return NextResponse.json({ user: requireUser(req) });
});
