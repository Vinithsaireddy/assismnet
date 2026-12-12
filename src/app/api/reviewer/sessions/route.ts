import { NextRequest, NextResponse } from "next/server";
import { assertReviewerAuthorized, handleApiError } from "@/lib/api/http";
import { getAssessmentService } from "@/services/container";
import type { SessionStatus } from "@/types/assessment";

export async function GET(req: NextRequest) {
  try {
    assertReviewerAuthorized(req);

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") ?? undefined;
    const statusParam = searchParams.get("status") ?? undefined;
    const sortParam = searchParams.get("sort") ?? "desc";

    const validStatuses: SessionStatus[] = [
      "IN_PROGRESS",
      "SUBMITTED",
      "EXPIRED",
    ];
    const status = validStatuses.includes(statusParam as SessionStatus)
      ? (statusParam as SessionStatus)
      : undefined;
    const sortOrder = sortParam === "asc" ? "asc" : "desc";

    const service = getAssessmentService();
    const sessions = await service.listReviewerSessions({
      search,
      status,
      sortOrder,
    });

    return NextResponse.json({ sessions }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
