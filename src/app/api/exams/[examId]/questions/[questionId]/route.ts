import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

type P = Ctx<{ examId: string; questionId: string }>;

export const PUT = apiHandler(async (req: NextRequest, ctx: P) => {
  const actor = requireUser(req);
  const { examId, questionId } = await ctx.params;
  const body = await parseBoundedJson(req);
  return NextResponse.json({
    question: getExamService().updateQuestion(actor, examId, questionId, body),
  });
});

export const DELETE = apiHandler(async (req: NextRequest, ctx: P) => {
  const actor = requireUser(req);
  const { examId, questionId } = await ctx.params;
  getExamService().deleteQuestion(actor, examId, questionId);
  return NextResponse.json({ deleted: true });
});
