import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const GET = apiHandler(async (req: NextRequest) => {
  const actor = requireUser(req);
  return NextResponse.json({ exams: getExamService().listExams(actor) });
});

export const POST = apiHandler(async (req: NextRequest) => {
  const actor = requireUser(req);
  const body = await parseBoundedJson(req);
  return NextResponse.json({ exam: getExamService().createExam(actor, body) }, { status: 201 });
});
