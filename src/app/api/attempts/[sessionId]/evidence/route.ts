import { NextResponse } from "next/server";
import { apiHandler, requireUser, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

const handler = apiHandler<Ctx<{ sessionId: string }>>(async (req, ctx) => {
  const actor = requireUser(req);
  const { sessionId } = await ctx.params;
  const change =
    req.method === "POST" ? await parseBoundedJson(req, 10000) : undefined;
  return NextResponse.json(
    getExamService().evidence(actor, sessionId, change, req.method==="GET" && req.nextUrl.searchParams.has("summary")),
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
export { handler as GET, handler as POST };
