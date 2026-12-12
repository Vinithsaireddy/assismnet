import { NextRequest } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { getExamService } from "@/services/container";

export const GET = apiHandler(async (req: NextRequest, ctx: Ctx<{ examId: string }>) => {
  const actor = requireUser(req);
  const { examId } = await ctx.params;
  const csv = await getExamService().exportCsv(actor, examId);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="exam-${examId.slice(0, 8)}-results.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
});
