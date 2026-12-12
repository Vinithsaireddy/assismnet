import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser } from "@/lib/api/guard";
import { getAccessService, getExamService } from "@/services/container";

export const GET = apiHandler(async (req: NextRequest) => {
  const actor = requireUser(req);
  const targetId = new URL(req.url).searchParams.get("targetId") ?? undefined;
  if (actor.role !== "admin" && targetId) await getExamService().getAttemptDetail(actor, targetId);
  return NextResponse.json({ entries: getAccessService().listAudit(actor, targetId) });
});
