import { NextResponse } from "next/server";
import { apiHandler, candidateToken, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const POST = apiHandler<Ctx<{ sessionId: string }>>(async (req, ctx) => {
  const { sessionId } = await ctx.params;
  return NextResponse.json(
    await getExamService().monitorAttempt(
      sessionId,
      candidateToken(req),
      await parseBoundedJson(req, 125000),
    ),
  );
});
