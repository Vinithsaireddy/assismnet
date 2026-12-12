import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/api/http";
import { assertAssessor } from "@/lib/api/guard";
import { getAssessmentService } from "@/services/container";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ evidenceId: string }> }
) {
  try {
    assertAssessor(req);
    const { evidenceId } = await context.params;
    const service = getAssessmentService();
    const media = await service.getReviewerEvidenceMedia(evidenceId);

    return new NextResponse(new Uint8Array(media.buffer), {
      status: 200,
      headers: {
        "Content-Type": media.mimeType,
        "Content-Length": String(media.buffer.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename="${media.fileName}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
