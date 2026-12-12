import { NextRequest, NextResponse } from "next/server";
import { apiHandler, candidateToken, type Ctx } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { getExamService } from "@/services/container";

export const POST = apiHandler(
  async (req: NextRequest, ctx: Ctx<{ sessionId: string }>) => {
    const { sessionId } = await ctx.params;
    const body = await parseBoundedJson(req);
    return NextResponse.json(
      await getExamService().runCandidateCode(
        sessionId,
        candidateToken(req),
        body
      )
    );
  }
);
