import { NextRequest, NextResponse } from "next/server";
import { handleApiError, parseBoundedJson } from "@/lib/api/http";
import { supportedLanguageSchema } from "@/lib/validation/schemas";
import { ServiceError } from "@/services/assessmentService";
import { getAssessmentService } from "@/services/container";

function extractCandidateToken(req: NextRequest): string {
  const headerToken = req.headers.get("x-session-token");
  if (headerToken) return headerToken.trim();

  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }
  return "";
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const token = extractCandidateToken(req);
    const service = getAssessmentService();
    const state = await service.getCandidateSessionState(id, token);
    return NextResponse.json(state, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const token = extractCandidateToken(req);
    const body = await parseBoundedJson<{ code?: unknown; language?: unknown }>(
      req
    );
    if (typeof body.code !== "string") {
      throw new ServiceError(400, "INVALID_DRAFT", "Draft code must be a string");
    }
    const langParse = supportedLanguageSchema.safeParse(body.language ?? "python");
    if (!langParse.success) {
      throw new ServiceError(
        400,
        "INVALID_LANGUAGE",
        langParse.error.issues[0]?.message || "Unsupported language"
      );
    }

    const service = getAssessmentService();
    const result = await service.saveCandidateDraft(
      id,
      token,
      body.code,
      langParse.data
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
