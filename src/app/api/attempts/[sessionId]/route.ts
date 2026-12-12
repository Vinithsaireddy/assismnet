import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { getExamService } from "@/services/container";

export const GET = apiHandler(async (req: NextRequest, ctx: Ctx<{ sessionId: string }>) => {
  const actor = requireUser(req);
  const { sessionId } = await ctx.params;
  return NextResponse.json(await getExamService().getAttemptDetail(actor, sessionId));
});
