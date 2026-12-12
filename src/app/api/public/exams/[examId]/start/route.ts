import { NextRequest, NextResponse } from "next/server";
import { apiHandler, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const POST = apiHandler(async (req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const { examId } = await ctx.params;
  const body = await parseBoundedJson(req);
  return NextResponse.json(await getExamService().startAttempt(examId, body), { status: 201 });
});
