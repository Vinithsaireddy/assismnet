import { NextRequest, NextResponse } from "next/server";
import { isServiceError, ServiceError } from "@/services/assessmentService";
import {
  REVIEWER_COOKIE_NAME,
  verifyReviewerAuthHeaderOrCookie,
} from "@/lib/auth/reviewer";

export const MAX_JSON_PAYLOAD_BYTES = 250_000; // 250 KB default request payload limit
export const MAX_EVIDENCE_JSON_PAYLOAD_BYTES = 7_500_000; // 7.5 MB envelope limit for 5MB base64 media uploads

export async function parseBoundedJson<T = unknown>(
  req: NextRequest,
  maxBytes: number = MAX_JSON_PAYLOAD_BYTES
): Promise<T> {
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > maxBytes) {
    throw new ServiceError(
      413,
      "PAYLOAD_TOO_LARGE",
      `Request body exceeds maximum allowed size of ${maxBytes} bytes`
    );
  }

  const rawText = await req.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new ServiceError(
      413,
      "PAYLOAD_TOO_LARGE",
      `Request body exceeds maximum allowed size of ${maxBytes} bytes`
    );
  }

  if (!rawText.trim()) {
    throw new ServiceError(400, "EMPTY_BODY", "Request JSON body cannot be empty");
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new ServiceError(400, "INVALID_JSON", "Malformed JSON request payload");
  }
}

export function assertReviewerAuthorized(req: NextRequest): void {
  const authHeader = req.headers.get("authorization");
  const cookieVal = req.cookies.get(REVIEWER_COOKIE_NAME)?.value;

  if (!verifyReviewerAuthHeaderOrCookie(authHeader, cookieVal)) {
    throw new ServiceError(
      401,
      "REVIEWER_UNAUTHORIZED",
      "Unauthorized: valid reviewer credentials are required"
    );
  }
}

export function handleApiError(err: unknown): NextResponse {
  if (isServiceError(err)) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode }
    );
  }

  // Never leak stack traces or internal database credentials in logs or responses
  console.error("[API_UNHANDLED_ERROR]", err instanceof Error ? err.message : "Unknown error");

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected server error occurred",
      },
    },
    { status: 500 }
  );
}
