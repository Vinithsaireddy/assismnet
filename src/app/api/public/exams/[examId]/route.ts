import { NextRequest, NextResponse } from "next/server";
import { apiHandler, type Ctx } from "@/lib/api/guard";
import { getExamService } from "@/services/container";

export const GET = apiHandler(async (_req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const { examId } = await ctx.params;
  return NextResponse.json(getExamService().publicExamInfo(examId));
});
