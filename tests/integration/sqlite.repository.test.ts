import { describe, it, expect } from "vitest";
import { SqliteSessionRepository } from "@/repositories/sqliteSessionRepository";
import { AssessmentService } from "@/services/assessmentService";

describe("SQLite Persistence Repository Integration", () => {
  it("persists sessions, consent, deduplicated telemetry, and atomic submissions in SQLite", async () => {
    const sqliteRepo = new SqliteSessionRepository(":memory:");
    const clock = () => new Date("2026-12-12T16:00:00.000Z");
    const service = new AssessmentService(sqliteRepo, clock);

    const started = await service.startSession({
      name: "SQLite Verified User",
      email: "sqlite@example.com",
      webcamConsent: true,
      screenConsent: true,
    });

    const telemetryRes = await service.recordTelemetryEvents({
      sessionId: started.sessionId,
      sessionToken: started.sessionToken,
      events: [
        {
          id: "sql_evt_1",
          eventType: "integrity_blur",
          clientTimestamp: "2026-12-12T16:01:00.000Z",
          metadata: { triggerSource: "window.blur" },
        },
        {
          id: "sql_evt_1", // duplicate inside same batch
          eventType: "integrity_blur",
          clientTimestamp: "2026-12-12T16:01:00.000Z",
          metadata: { triggerSource: "window.blur" },
        },
      ],
    });

    expect(telemetryRes.acceptedCount).toBe(1);
    expect(telemetryRes.duplicateCount).toBe(1);

    const submitRes = await service.submitSession({
      sessionId: started.sessionId,
      sessionToken: started.sessionToken,
      submittedCode: "def evaluate_requests(): return []",
      language: "python",
    });
    expect(submitRes.status).toBe("SUBMITTED");

    const audit = await service.getReviewerSessionDetail(started.sessionId);
    expect(audit.candidate.name).toBe("SQLite Verified User");
    expect(audit.consent?.webcamConsent).toBe(true);
    expect(audit.consent?.screenConsent).toBe(true);
    expect(audit.events).toHaveLength(1);
    expect(audit.submittedCode).toBe("def evaluate_requests(): return []");
  });
});
