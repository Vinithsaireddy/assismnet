import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { InMemorySessionRepository } from "@/repositories/inMemorySessionRepository";
import { InMemoryEvidenceStore } from "@/lib/evidence/blobStore";
import { AssessmentService } from "@/services/assessmentService";
import * as container from "@/services/container";

import { POST as startSessionRoute } from "@/app/api/sessions/start/route";
import { POST as recordEventsRoute } from "@/app/api/sessions/events/route";
import { POST as recordEvidenceRoute } from "@/app/api/sessions/evidence/route";
import { POST as submitSessionRoute } from "@/app/api/sessions/submit/route";
import { GET as getCandidateSessionRoute } from "@/app/api/sessions/[id]/route";
import { GET as listReviewerSessionsRoute } from "@/app/api/reviewer/sessions/route";
import { GET as getReviewerSessionDetailRoute } from "@/app/api/reviewer/sessions/[id]/route";
import { GET as getReviewerEvidenceRoute } from "@/app/api/reviewer/evidence/[evidenceId]/route";

function makeJsonRequest(
  url: string,
  method: string,
  body?: unknown,
  headers?: Record<string, string>
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(headers ?? {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("REST API Integration Suite (UC-01 through UC-06)", () => {
  let repo: InMemorySessionRepository;
  let blobStore: InMemoryEvidenceStore;
  let clockTime: Date;

  beforeEach(() => {
    repo = new InMemorySessionRepository();
    blobStore = new InMemoryEvidenceStore();
    clockTime = new Date("2026-12-12T14:00:00.000Z");
    const testService = new AssessmentService(
      repo,
      () => clockTime,
      blobStore
    );
    vi.spyOn(container, "getAssessmentService").mockReturnValue(testService);
    process.env.REVIEWER_PASSCODE = "proctor-admin-2026";
  });

  it("UC-01: POST /api/sessions/start initializes session and rejects missing consent or invalid email", async () => {
    // Invalid email -> 400
    const badReq = makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
      name: "Alice",
      email: "invalid-email",
      webcamConsent: true,
      screenConsent: true,
    });
    const badRes = await startSessionRoute(badReq);
    expect(badRes.status).toBe(400);

    // Valid onboarding -> 201
    const okReq = makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
      name: "Alice Engineer",
      email: "alice@example.com",
      webcamConsent: true,
      screenConsent: true,
    });
    const okRes = await startSessionRoute(okReq);
    expect(okRes.status).toBe(201);
    const payload = await okRes.json();
    expect(payload.sessionId).toBeTruthy();
    expect(payload.sessionToken).toHaveLength(64);
    expect(payload.durationSeconds).toBe(900);
    expect(payload.status).toBe("IN_PROGRESS");
  });

  it("UC-02 & UC-03: POST /api/sessions/events persists blur/focus/paste/snapshot and deduplicates stable IDs", async () => {
    const startRes = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Bob Coder",
        email: "bob@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const { sessionId, sessionToken } = await startRes.json();

    // Unauthorized token -> 401
    const unauthRes = await recordEventsRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/events", "POST", {
        sessionId,
        sessionToken: "0".repeat(64),
        events: [
          {
            id: "evt_blur_1",
            eventType: "integrity_blur",
            clientTimestamp: clockTime.toISOString(),
            metadata: { triggerSource: "window.blur" },
          },
        ],
      })
    );
    expect(unauthRes.status).toBe(401);

    // Valid batch with blur, focus, clipboard_paste, and snapshot
    const eventsBatch = [
      {
        id: "evt_blur_1",
        eventType: "integrity_blur",
        clientTimestamp: "2026-12-12T14:01:00.000Z",
        metadata: { triggerSource: "window.blur" },
      },
      {
        id: "evt_focus_1",
        eventType: "integrity_focus",
        clientTimestamp: "2026-12-12T14:01:05.000Z",
        metadata: { triggerSource: "window.focus" },
      },
      {
        id: "evt_paste_1",
        eventType: "clipboard_paste",
        clientTimestamp: "2026-12-12T14:02:00.000Z",
        metadata: { characterCount: 150, target: "code_editor" },
      },
      {
        id: "evt_snap_1",
        eventType: "snapshot",
        clientTimestamp: "2026-12-12T14:00:30.000Z",
        metadata: { sequenceNumber: 1, snapshotType: "synthetic_canvas_heartbeat" },
      },
    ];

    const batchRes = await recordEventsRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/events", "POST", {
        sessionId,
        sessionToken,
        events: eventsBatch,
      })
    );
    expect(batchRes.status).toBe(200);
    const batchJson = await batchRes.json();
    expect(batchJson.acceptedCount).toBe(4);
    expect(batchJson.duplicateCount).toBe(0);

    // Resend overlapping duplicate event IDs -> deduplicated idempotently
    const retryRes = await recordEventsRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/events", "POST", {
        sessionId,
        sessionToken,
        events: eventsBatch,
      })
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.acceptedCount).toBe(0);
    expect(retryJson.duplicateCount).toBe(4);
  });

  it("UC-04 & UC-05: POST /api/sessions/submit handles auto-expiration, prevents double submission (409), and blocks expired submissions (410)", async () => {
    const startRes = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Carla Dev",
        email: "carla@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const { sessionId, sessionToken } = await startRes.json();

    // Concurrent double submission race simulation
    const [sub1, sub2] = await Promise.all([
      submitSessionRoute(
        makeJsonRequest("http://localhost:3000/api/sessions/submit", "POST", {
          sessionId,
          sessionToken,
          submittedCode: "function evaluateRequests() { return [true]; }",
          language: "javascript",
          submissionSource: "MANUAL",
        })
      ),
      submitSessionRoute(
        makeJsonRequest("http://localhost:3000/api/sessions/submit", "POST", {
          sessionId,
          sessionToken,
          submittedCode: "function evaluateRequests() { return [false]; }",
          language: "javascript",
          submissionSource: "MANUAL",
        })
      ),
    ]);

    const statuses = [sub1.status, sub2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Start a second session to verify hard expiration (410 Gone)
    const startExpired = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Expired User",
        email: "expired@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const expiredSess = await startExpired.json();

    // Advance clock 20 minutes past start (> 15m + 30s grace)
    clockTime = new Date("2026-12-12T14:20:00.000Z");

    const lateRes = await submitSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/submit", "POST", {
        sessionId: expiredSess.sessionId,
        sessionToken: expiredSess.sessionToken,
        submittedCode: "late submission",
        language: "python",
      })
    );
    expect(lateRes.status).toBe(410);

    // UC-04: Start third session and trigger AUTO_EXPIRATION right at 15:00 mark (within 30s grace)
    clockTime = new Date("2026-12-12T15:00:00.000Z");
    const autoStart = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Auto Submit User",
        email: "auto@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const autoSess = await autoStart.json();

    clockTime = new Date("2026-12-12T15:15:02.000Z"); // 2s past 15:00 expiration (inside grace period)
    const autoSubRes = await submitSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/submit", "POST", {
        sessionId: autoSess.sessionId,
        sessionToken: autoSess.sessionToken,
        submittedCode: "# auto-submitted code at 00:00",
        language: "python",
        submissionSource: "AUTO_EXPIRATION",
      })
    );
    expect(autoSubRes.status).toBe(200);
    const autoSubData = await autoSubRes.json();
    expect(autoSubData.status).toBe("EXPIRED");
  });

  it("UC-06 & Security: Reviewer endpoints enforce authentication, prevent IDOR/token leaks, and calculate flags", async () => {
    const startRes = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Diana Security",
        email: "diana@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const { sessionId, sessionToken } = await startRes.json();

    // Candidate IDOR check: GET /api/sessions/:id without valid token -> 401
    const idorAttempt = await getCandidateSessionRoute(
      makeJsonRequest(`http://localhost:3000/api/sessions/${sessionId}`, "GET", undefined, {
        "x-session-token": "wrong_token_12345",
      }),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(idorAttempt.status).toBe(401);

    // Record large paste telemetry + submit code
    await recordEventsRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/events", "POST", {
        sessionId,
        sessionToken,
        events: [
          {
            id: "diana_paste_large",
            eventType: "clipboard_paste",
            clientTimestamp: clockTime.toISOString(),
            metadata: { characterCount: 185, target: "code_editor" },
          },
        ],
      })
    );

    await submitSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/submit", "POST", {
        sessionId,
        sessionToken,
        submittedCode: "public class RateLimiter {}",
        language: "java",
      })
    );

    // Unauthorized reviewer list access -> 401
    const unauthReviewerList = await listReviewerSessionsRoute(
      makeJsonRequest("http://localhost:3000/api/reviewer/sessions", "GET")
    );
    expect(unauthReviewerList.status).toBe(401);

    // Authorized reviewer list access
    const authHeaders = { Authorization: "Bearer proctor-admin-2026" };
    const authListRes = await listReviewerSessionsRoute(
      makeJsonRequest(
        "http://localhost:3000/api/reviewer/sessions?search=diana",
        "GET",
        undefined,
        authHeaders
      )
    );
    expect(authListRes.status).toBe(200);
    const listData = await authListRes.json();
    expect(listData.sessions).toHaveLength(1);
    expect(listData.sessions[0].candidateName).toBe("Diana Security");
    expect(listData.sessions[0].flaggedEventCount).toBeGreaterThanOrEqual(1);
    // Ensure session token or hash is NEVER leaked in reviewer response
    expect(JSON.stringify(listData)).not.toContain(sessionToken);
    expect(listData.sessions[0]).not.toHaveProperty("sessionToken");
    expect(listData.sessions[0]).not.toHaveProperty("sessionTokenHash");

    // Authorized reviewer session detail audit
    const detailRes = await getReviewerSessionDetailRoute(
      makeJsonRequest(
        `http://localhost:3000/api/reviewer/sessions/${sessionId}`,
        "GET",
        undefined,
        authHeaders
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(detailRes.status).toBe(200);
    const detailData = await detailRes.json();
    expect(detailData.submittedCode).toBe("public class RateLimiter {}");
    expect(detailData.language).toBe("java");
    expect(detailData.integritySummary.totalPasteEvents).toBe(1);
    expect(
      detailData.integritySummary.flags.some(
        (f: { code: string }) => f.code === "LARGE_CLIPBOARD_PASTE"
      )
    ).toBe(true);
    expect(JSON.stringify(detailData)).not.toContain(sessionToken);
  });

  it("Suspicious Evidence Upload & Protected Assessor Media Access: stores snapshots/recordings securely and blocks unauthorized access", async () => {
    const startRes = await startSessionRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/start", "POST", {
        name: "Vikram Suspect",
        email: "vikram@example.com",
        webcamConsent: true,
        screenConsent: true,
      })
    );
    const { sessionId, sessionToken } = await startRes.json();

    const fakeJpegBase64 =
      "data:image/jpeg;base64," + Buffer.from("fake-jpeg-bytes-phone").toString("base64");
    const fakeWebmBase64 =
      "data:video/webm;base64," + Buffer.from("fake-webm-bytes-5sec-away").toString("base64");

    // Reject evidence upload with invalid candidate token -> 401
    const badTokenEv = await recordEvidenceRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/evidence", "POST", {
        id: "evd_unauth_1",
        sessionId,
        sessionToken: "x".repeat(64),
        violationType: "PHONE_DETECTED",
        mediaType: "SNAPSHOT",
        mimeType: "image/jpeg",
        base64Data: fakeJpegBase64,
        clientTimestamp: clockTime.toISOString(),
      })
    );
    expect(badTokenEv.status).toBe(401);

    // Upload Phone Detection Snapshot -> 201
    const phoneEvRes = await recordEvidenceRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/evidence", "POST", {
        id: "evd_phone_1",
        sessionId,
        sessionToken,
        violationType: "PHONE_DETECTED",
        mediaType: "SNAPSHOT",
        mimeType: "image/jpeg",
        base64Data: fakeJpegBase64,
        clientTimestamp: clockTime.toISOString(),
        metadata: { confidence: 0.94 },
      })
    );
    expect(phoneEvRes.status).toBe(201);

    // Upload 5s Tab-Away Screen Recording -> 201
    const recEvRes = await recordEvidenceRoute(
      makeJsonRequest("http://localhost:3000/api/sessions/evidence", "POST", {
        id: "evd_rec_1",
        sessionId,
        sessionToken,
        violationType: "PROLONGED_TAB_SWITCH_RECORDING",
        mediaType: "SCREEN_RECORDING",
        mimeType: "video/webm",
        base64Data: fakeWebmBase64,
        durationMs: 3600,
        clientTimestamp: clockTime.toISOString(),
        metadata: { awayDurationSeconds: 6.2 },
      })
    );
    expect(recEvRes.status).toBe(201);

    // Unauthenticated attempt to fetch evidence media -> 401 Unauthorized!
    const unauthMediaRes = await getReviewerEvidenceRoute(
      makeJsonRequest(
        "http://localhost:3000/api/reviewer/evidence/evd_phone_1",
        "GET"
      ),
      { params: Promise.resolve({ evidenceId: "evd_phone_1" }) }
    );
    expect(unauthMediaRes.status).toBe(401);

    // Authorized assessor retrieves binary evidence media -> 200 image/jpeg
    const authHeaders = { Authorization: "Bearer proctor-admin-2026" };
    const authMediaRes = await getReviewerEvidenceRoute(
      makeJsonRequest(
        "http://localhost:3000/api/reviewer/evidence/evd_phone_1",
        "GET",
        undefined,
        authHeaders
      ),
      { params: Promise.resolve({ evidenceId: "evd_phone_1" }) }
    );
    expect(authMediaRes.status).toBe(200);
    expect(authMediaRes.headers.get("content-type")).toBe("image/jpeg");
    const bodyBuf = Buffer.from(await authMediaRes.arrayBuffer());
    expect(bodyBuf.toString()).toBe("fake-jpeg-bytes-phone");

    // Verify candidate is highlighted as CRITICAL Risk Alert in assessor dashboard
    const detailRes = await getReviewerSessionDetailRoute(
      makeJsonRequest(
        `http://localhost:3000/api/reviewer/sessions/${sessionId}`,
        "GET",
        undefined,
        authHeaders
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    const detail = await detailRes.json();
    expect(detail.evidence).toHaveLength(2);
    expect(detail.integritySummary.risk.isHighRiskAlert).toBe(true);
    expect(["HIGH", "CRITICAL"]).toContain(
      detail.integritySummary.risk.riskLevel
    );
  });
});
