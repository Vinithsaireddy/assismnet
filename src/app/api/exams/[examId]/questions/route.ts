import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  const body = await parseBoundedJson(req);
  return NextResponse.json(
    { question: getExamService().addQuestion(actor, examId, body) },
    { status: 201 }
  );
});
