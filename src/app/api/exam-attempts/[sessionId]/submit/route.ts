import { NextRequest, NextResponse } from "next/server";
import { apiHandler, candidateToken, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";
import type { AttemptSubmitSource } from "@/services/examService";

export const POST = apiHandler(async (req: NextRequest, ctx: Ctx<{ sessionId: string }>) => {
  const { sessionId } = await ctx.params;
  const body = await parseBoundedJson<{ source?: string; answers?: unknown }>(req);
  const source: AttemptSubmitSource =
    body.source === "AUTO_EXPIRATION" ? body.source : "MANUAL";
  return NextResponse.json(
    await getExamService().submitAttempt(sessionId, candidateToken(req), source, body.answers)
  );
});
