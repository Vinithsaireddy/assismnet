import { NextRequest, NextResponse } from "next/server";
import { apiHandler, candidateToken, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const PUT = apiHandler(async (req: NextRequest, ctx: Ctx<{ sessionId: string }>) => {
  const { sessionId } = await ctx.params;
  const body = await parseBoundedJson(req);
  return NextResponse.json(await getExamService().saveAnswers(sessionId, candidateToken(req), body));
});
