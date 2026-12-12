import { NextRequest, NextResponse } from "next/server";
import { handleApiError, parseBoundedJson } from "@/lib/api/http";
import { getAssessmentService } from "@/services/container";

export async function POST(req: NextRequest) {
  try {
    const body = await parseBoundedJson(req);
    const service = getAssessmentService();
    const result = await service.recordTelemetryEvents(body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
