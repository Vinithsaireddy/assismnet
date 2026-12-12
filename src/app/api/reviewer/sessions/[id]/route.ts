import { NextRequest, NextResponse } from "next/server";
import { assertReviewerAuthorized, handleApiError } from "@/lib/api/http";
import { getAssessmentService } from "@/services/container";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertReviewerAuthorized(req);
    const { id } = await context.params;
    const service = getAssessmentService();
    const detail = await service.getReviewerSessionDetail(id);
    return NextResponse.json(detail, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
