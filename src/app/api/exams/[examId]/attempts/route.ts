import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { getExamService } from "@/services/container";
import type { AttemptQuery } from "@/services/examService";
import type { SessionStatus } from "@/types/assessment";

export const GET = apiHandler(async (req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const result = sp.get("result");
  const sortBy = sp.get("sortBy");
  const query: AttemptQuery = {
    status: ["IN_PROGRESS", "SUBMITTED", "EXPIRED"].includes(status ?? "")
      ? (status as SessionStatus)
      : undefined,
    result: ["PASS", "FAIL", "PENDING"].includes(result ?? "")
      ? (result as AttemptQuery["result"])
      : undefined,
    search: sp.get("search") ?? undefined,
    sortBy: ["startedAt", "score", "risk", "status"].includes(sortBy ?? "")
      ? (sortBy as AttemptQuery["sortBy"])
      : undefined,
    order: sp.get("order") === "asc" ? "asc" : "desc",
  };
  return NextResponse.json({ attempts: await getExamService().listAttempts(actor, examId, query) });
});
