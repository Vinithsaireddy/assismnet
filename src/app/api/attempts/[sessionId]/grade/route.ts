import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest, ctx: Ctx<{ sessionId: string }>) => {
  const actor = requireUser(req);
  const { sessionId } = await ctx.params;
  const b = await parseBoundedJson<{ questionId?: unknown; awardedMarks?: unknown; note?: unknown }>(req);
  const result = await getExamService().gradeAnswer(
    actor,
    sessionId,
    String(b.questionId ?? ""),
    b.awardedMarks,
    b.note
  );
  return NextResponse.json({ result });
});
