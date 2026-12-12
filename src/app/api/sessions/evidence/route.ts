import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  MAX_EVIDENCE_JSON_PAYLOAD_BYTES,
  parseBoundedJson,
} from "@/lib/api/http";
import { getAssessmentService } from "@/services/container";

export async function POST(req: NextRequest) {
  try {
    const body = await parseBoundedJson(req, MAX_EVIDENCE_JSON_PAYLOAD_BYTES);
    const service = getAssessmentService();
    const result = await service.recordEvidence(body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
