import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { getExamService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  return NextResponse.json({ exam: getExamService().cloneExam(actor, examId) }, { status: 201 });
});
