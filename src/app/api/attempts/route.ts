import { NextResponse } from "next/server";
import { apiHandler, requireUser } from "@/lib/api/guard";
import { getExamService } from "@/services/container";

export const GET = apiHandler(async (req) => {
  const actor = requireUser(req);
  return NextResponse.json(
    { attempts: getExamService().evidenceIndex(actor) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
