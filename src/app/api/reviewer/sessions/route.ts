import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/api/http";
import { assertAssessor } from "@/lib/api/guard";
import { getAssessmentService } from "@/services/container";
import type { RiskLevel, SessionStatus } from "@/types/assessment";

export async function GET(req: NextRequest) {
  try {
    assertAssessor(req);

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") ?? undefined;
    const statusParam = searchParams.get("status") ?? undefined;
    const riskParam = searchParams.get("risk") ?? undefined;
    const highRiskParam = searchParams.get("highRisk") === "true";
    const sortParam = searchParams.get("sort") ?? "desc";

    const validStatuses: SessionStatus[] = [
      "IN_PROGRESS",
      "SUBMITTED",
      "EXPIRED",
    ];
    const status = validStatuses.includes(statusParam as SessionStatus)
      ? (statusParam as SessionStatus)
      : undefined;

    const validRisks: RiskLevel[] = ["LOW", "MODERATE", "HIGH", "CRITICAL"];
    const riskLevel = validRisks.includes(riskParam as RiskLevel)
      ? (riskParam as RiskLevel)
      : undefined;

    const sortOrder = sortParam === "asc" ? "asc" : "desc";

    const service = getAssessmentService();
    const sessions = await service.listReviewerSessions({
      search,
      status,
      riskLevel,
      onlyHighRisk: highRiskParam || undefined,
      sortOrder,
    });

    return NextResponse.json({ sessions }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
