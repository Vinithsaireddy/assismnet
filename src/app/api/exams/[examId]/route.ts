import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

type P = Ctx<{ examId: string }>;

export const GET = apiHandler(async (req: NextRequest, ctx: P) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  return NextResponse.json(getExamService().getExam(actor, examId));
});

export const PUT = apiHandler(async (req: NextRequest, ctx: P) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  const body = await parseBoundedJson(req);
  return NextResponse.json({ exam: getExamService().updateExam(actor, examId, body) });
});

export const DELETE = apiHandler(async (req: NextRequest, ctx: P) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  return NextResponse.json(getExamService().deleteExam(actor, examId));
});
