import { describe, it, expect, vi } from "vitest";
import {
  validateCandidateInput,
  validateEmail,
  validateTelemetryBatch,
  validateSubmissionInput,
} from "@/lib/validation/schemas";
import {
  calculateExpirationTime,
  calculateRemainingSeconds,
  evaluateSubmissionDeadline,
  formatCountdown,
} from "@/lib/timer/deadline";
import {
  TelemetryQueueManager,
  buildClipboardPastePayload,
  buildSyntheticSnapshotPayload,
} from "@/lib/telemetry/queue";
import { analyzeIntegrityEvents } from "@/lib/flags/analyzer";
import { InMemorySessionRepository } from "@/repositories/inMemorySessionRepository";
import { AssessmentService, ServiceError } from "@/services/assessmentService";
import { hashSessionToken, verifySessionToken, generateSessionToken } from "@/lib/auth/token";
import {
  evaluateEditorPaste,
  evaluateTabSwitchStrike,
} from "@/lib/proctoring/pasteAndTabGuard";
import {
  analyzeRgbaFramePixels,
  isCameraObstructedMetrics,
} from "@/lib/proctoring/evidenceMonitor";
import { computeRiskAssessment } from "@/lib/flags/analyzer";
import type { IntegrityEventEntity } from "@/types/assessment";

describe("1-3. Candidate Input, Email, and Consent Validation", () => {
  it("accepts valid candidate name, email, and explicit dual consent", () => {
    const res = validateCandidateInput({
      name: "  Priya Sharma  ",
      email: "  Priya.Sharma@Example.com ",
      webcamConsent: true,
      screenConsent: true,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.name).toBe("Priya Sharma");
      expect(res.data.email).toBe("priya.sharma@example.com");
    }
  });

  it("rejects empty or 1-character candidate names", () => {
    expect(
      validateCandidateInput({
        name: " ",
        email: "valid@example.com",
        webcamConsent: true,
        screenConsent: true,
      }).success
    ).toBe(false);

    expect(
      validateCandidateInput({
        name: "A",
        email: "valid@example.com",
        webcamConsent: true,
        screenConsent: true,
      }).success
    ).toBe(false);
  });

  it("validates email formatting across normal and edge cases", () => {
    expect(validateEmail("engineer@company.io")).toBe(true);
    expect(validateEmail("user.name+tag@sub.domain.org")).toBe(true);
    expect(validateEmail("")).toBe(false);
    expect(validateEmail("plainaddress")).toBe(false);
    expect(validateEmail("@missinguser.com")).toBe(false);
    expect(validateEmail("user@missingtld")).toBe(false);
    expect(validateEmail("user@domain.c")).toBe(false);
  });

  it("rejects session creation when either webcam or screen consent is false", () => {
    const missingWebcam = validateCandidateInput({
      name: "Valid Name",
      email: "valid@example.com",
      webcamConsent: false,
      screenConsent: true,
    });
    expect(missingWebcam.success).toBe(false);

    const missingScreen = validateCandidateInput({
      name: "Valid Name",
      email: "valid@example.com",
      webcamConsent: true,
      screenConsent: false,
    });
    expect(missingScreen.success).toBe(false);
  });
});

describe("4-7. Authoritative Timing, Expiration, Remaining Time, and Deadlines", () => {
  it("calculates exact 15-minute (900s) expiration timestamp from start time", () => {
    const start = new Date("2026-12-12T10:00:00.000Z");
    const expires = calculateExpirationTime(start, 900);
    expect(expires.toISOString()).toBe("2026-12-12T10:15:00.000Z");
  });

  it("calculates remaining seconds accurately and clamps expired timestamps to 0", () => {
    const expires = new Date("2026-12-12T10:15:00.000Z");
    expect(
      calculateRemainingSeconds(expires, new Date("2026-12-12T10:00:00.000Z"))
    ).toBe(900);
    expect(
      calculateRemainingSeconds(expires, new Date("2026-12-12T10:14:30.200Z"))
    ).toBe(30);
    expect(
      calculateRemainingSeconds(expires, new Date("2026-12-12T10:16:00.000Z"))
    ).toBe(0);
    expect(formatCountdown(900)).toBe("15:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-15)).toBe("00:00");
  });

  it("evaluates server-side deadline windows including network grace period", () => {
    const expires = new Date("2026-12-12T10:15:00.000Z");

    // 5 minutes before deadline
    const activeEval = evaluateSubmissionDeadline(
      expires,
      new Date("2026-12-12T10:10:00.000Z"),
      30
    );
    expect(activeEval.isWithinStandardWindow).toBe(true);
    expect(activeEval.isHardExpired).toBe(false);

    // 10 seconds after deadline (within 30s grace window for auto-submit latency)
    const graceEval = evaluateSubmissionDeadline(
      expires,
      new Date("2026-12-12T10:15:10.000Z"),
      30
    );
    expect(graceEval.isWithinStandardWindow).toBe(false);
    expect(graceEval.isWithinGraceWindow).toBe(true);
    expect(graceEval.isHardExpired).toBe(false);

    // 45 seconds after deadline (hard expired)
    const expiredEval = evaluateSubmissionDeadline(
      expires,
      new Date("2026-12-12T10:15:45.000Z"),
      30
    );
    expect(expiredEval.isWithinGraceWindow).toBe(false);
    expect(expiredEval.isHardExpired).toBe(true);
  });
});

describe("8-10. Telemetry Validation, Privacy Formatting, and Queue Deduplication", () => {
  it("formats clipboard paste payload with character count only and blocks raw text fields", () => {
    const payload = buildClipboardPastePayload(145, "code_editor");
    expect(payload.eventType).toBe("clipboard_paste");
    expect(payload.metadata).toEqual({
      characterCount: 145,
      target: "code_editor",
      privacyRedacted: true,
    });
    expect(payload.metadata).not.toHaveProperty("clipboardText");

    // Schema must reject payloads attempting to smuggle raw clipboard text
    const invalidPrivacyBatch = validateTelemetryBatch({
      sessionId: "sess-1",
      sessionToken: "a".repeat(64),
      events: [
        {
          id: "evt_privacy_1",
          eventType: "clipboard_paste",
          clientTimestamp: new Date().toISOString(),
          metadata: {
            characterCount: 25,
            pastedText: "secret leaked code",
          },
        },
      ],
    });
    expect(invalidPrivacyBatch.success).toBe(false);
  });

  it("handles zero-length or negative paste character counts safely", () => {
    const emptyPaste = buildClipboardPastePayload(0);
    expect(emptyPaste.metadata?.characterCount).toBe(0);

    const malformedPaste = buildClipboardPastePayload(Number.NaN);
    expect(malformedPaste.metadata?.characterCount).toBe(0);
  });

  it("deduplicates repeated event IDs and coalesces rapid duplicate focus/blur transitions in client queue", async () => {
    const sentBatches: unknown[] = [];
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBatches.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ acceptedCount: 2 }), { status: 200 });
    }) as unknown as typeof fetch;

    const queue = new TelemetryQueueManager({
      sessionId: "sess-123",
      sessionToken: "tok-".repeat(16),
      storage: null,
      fetchImpl: mockFetch,
    });

    // Simulate window.blur and document.visibilitychange firing together
    const firstBlur = queue.recordFocusChange("integrity_blur", "window.blur");
    const duplicateBlur = queue.recordFocusChange(
      "integrity_blur",
      "document.visibilitychange"
    );
    expect(firstBlur).not.toBeNull();
    expect(duplicateBlur).toBeNull();

    const regainFocus = queue.recordFocusChange("integrity_focus", "window.focus");
    expect(regainFocus).not.toBeNull();

    // Re-enqueuing same stable event ID must be rejected
    const snap = buildSyntheticSnapshotPayload(1, "python");
    expect(queue.enqueue(snap)).toBe(true);
    expect(queue.enqueue(snap)).toBe(false);

    expect(queue.getPendingCount()).toBe(3);
    await queue.flush();
    expect(queue.getPendingCount()).toBe(0);
    expect(sentBatches).toHaveLength(1);
  });
});

describe("11. Integrity Flag Aggregation & Corrupt Telemetry Fallbacks", () => {
  it("flags >3 tab switches, >100 char pastes, missing heartbeats, and isolates corrupt JSON", () => {
    const start = new Date("2026-12-12T10:00:00.000Z");
    const end = new Date("2026-12-12T10:10:00.000Z"); // 10 minutes elapsed, 0 snapshots -> missing heartbeats!

    const events: IntegrityEventEntity[] = [];
    // 4 alternating blur/focus cycles (>3 blurs)
    for (let i = 1; i <= 4; i++) {
      events.push({
        id: `blur_${i}`,
        sessionId: "s1",
        eventType: "integrity_blur",
        clientTimestamp: new Date(start.getTime() + i * 20_000),
        serverTimestamp: new Date(start.getTime() + i * 20_000),
        metadata: JSON.stringify({ triggerSource: "window.blur" }),
        createdAt: start,
      });
      events.push({
        id: `focus_${i}`,
        sessionId: "s1",
        eventType: "integrity_focus",
        clientTimestamp: new Date(start.getTime() + i * 20_000 + 5_000),
        serverTimestamp: new Date(start.getTime() + i * 20_000 + 5_000),
        metadata: JSON.stringify({ triggerSource: "window.focus" }),
        createdAt: start,
      });
    }

    // Large paste > 100 chars
    events.push({
      id: "paste_large",
      sessionId: "s1",
      eventType: "clipboard_paste",
      clientTimestamp: new Date(start.getTime() + 200_000),
      serverTimestamp: new Date(start.getTime() + 200_000),
      metadata: JSON.stringify({ characterCount: 250, target: "code_editor" }),
      createdAt: start,
    });

    // Corrupt JSON telemetry event
    events.push({
      id: "corrupt_evt_1",
      sessionId: "s1",
      eventType: "snapshot",
      clientTimestamp: new Date(start.getTime() + 250_000),
      serverTimestamp: new Date(start.getTime() + 250_000),
      metadata: "{not-valid-json",
      createdAt: start,
    });

    const result = analyzeIntegrityEvents(events, {
      startedAt: start,
      endedAt: end,
    });

    expect(result.summary.totalBlurEvents).toBe(4);
    expect(result.summary.totalFocusEvents).toBe(4);
    expect(result.summary.totalPasteEvents).toBe(1);
    expect(result.summary.hasCorruptTelemetry).toBe(true);
    expect(result.summary.hasMissingTelemetryWarning).toBe(true);

    const codes = result.summary.flags.map((f) => f.code);
    expect(codes).toContain("EXCESSIVE_TAB_SWITCHES");
    expect(codes).toContain("LARGE_CLIPBOARD_PASTE");
    expect(codes).toContain("MISSING_HEARTBEATS");
    expect(codes).toContain("CORRUPT_METADATA");
  });
});

describe("12-13. Session Lifecycle, Token Hashing, and Submission Idempotency", () => {
  it("hashes session tokens securely and verifies in constant time", () => {
    const raw = generateSessionToken();
    const hashed = hashSessionToken(raw);
    expect(hashed).not.toBe(raw);
    expect(verifySessionToken(raw, hashed)).toBe(true);
    expect(verifySessionToken("wrong-token", hashed)).toBe(false);
  });

  it("enforces single atomic submission, rejects duplicates with 409, and transitions statuses properly", async () => {
    let currentNow = new Date("2026-12-12T12:00:00.000Z");
    const repo = new InMemorySessionRepository();
    const service = new AssessmentService(repo, () => currentNow);

    const started = await service.startSession({
      name: "Test Candidate",
      email: "candidate@example.com",
      webcamConsent: true,
      screenConsent: true,
    });
    expect(started.status).toBe("IN_PROGRESS");

    // Advance 5 minutes and submit manually
    currentNow = new Date("2026-12-12T12:05:00.000Z");
    const firstSubmit = await service.submitSession({
      sessionId: started.sessionId,
      sessionToken: started.sessionToken,
      submittedCode: "def evaluate_requests(): return [True]",
      language: "python",
      submissionSource: "MANUAL",
    });
    expect(firstSubmit.status).toBe("SUBMITTED");

    // Second submission attempt must throw 409 Conflict
    await expect(
      service.submitSession({
        sessionId: started.sessionId,
        sessionToken: started.sessionToken,
        submittedCode: "overwritten code",
        language: "python",
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "ALREADY_FINALIZED",
    } satisfies Partial<ServiceError>);

    // Verify original submitted code was preserved
    const detail = await service.getReviewerSessionDetail(started.sessionId);
    expect(detail.submittedCode).toBe("def evaluate_requests(): return [True]");
    expect(detail.status).toBe("SUBMITTED");
  });

  it("rejects submissions past deadline + grace window with 410 Gone and marks session EXPIRED", async () => {
    let currentNow = new Date("2026-12-12T12:00:00.000Z");
    const repo = new InMemorySessionRepository();
    const service = new AssessmentService(repo, () => currentNow);

    const started = await service.startSession({
      name: "Late Candidate",
      email: "late@example.com",
      webcamConsent: true,
      screenConsent: true,
    });

    // Advance 16 minutes (past 15m + 30s grace)
    currentNow = new Date("2026-12-12T12:16:00.000Z");

    await expect(
      service.submitSession({
        sessionId: started.sessionId,
        sessionToken: started.sessionToken,
        submittedCode: "too late",
        language: "python",
      })
    ).rejects.toMatchObject({
      statusCode: 410,
      code: "SUBMISSION_DEADLINE_EXCEEDED",
    });

    const detail = await service.getReviewerSessionDetail(started.sessionId);
    expect(detail.status).toBe("EXPIRED");
  });

  it("validates submission payload schema limits", () => {
    const valid = validateSubmissionInput({
      sessionId: "s1",
      sessionToken: "t".repeat(32),
      submittedCode: "print(1)",
      language: "python",
    });
    expect(valid.success).toBe(true);

    const unsupportedLang = validateSubmissionInput({
      sessionId: "s1",
      sessionToken: "t".repeat(32),
      submittedCode: "fn main() {}",
      language: "rust",
    });
    expect(unsupportedLang.success).toBe(false);
  });
});

describe("14. Strict Proctoring Controls: Internal vs External Paste & 3-Strike Tab Auto-Submit", () => {
  it("allows pasting code copied internally from the editor while blocking external pastes", () => {
    const internalSnippet = "    window.append(timestamp)\n    return True";

    // External paste when nothing was copied inside editor -> BLOCKED
    const blocked1 = evaluateEditorPaste("import os; os.system('ls')", null);
    expect(blocked1.allowed).toBe(false);
    expect(blocked1.source).toBe("EXTERNAL_BLOCKED");
    expect(blocked1.characterCount).toBe(26);

    // Internal copy-paste matching editor selection -> ALLOWED
    const allowedInternal = evaluateEditorPaste(
      internalSnippet,
      internalSnippet
    );
    expect(allowedInternal.allowed).toBe(true);
    expect(allowedInternal.source).toBe("INTERNAL_EDITOR");

    // External clipboard overwrote OS clipboard with different text -> BLOCKED
    const blocked2 = evaluateEditorPaste(
      "def external_answer(): pass",
      internalSnippet
    );
    expect(blocked2.allowed).toBe(false);
    expect(blocked2.source).toBe("EXTERNAL_BLOCKED");
  });

  it("issues 3 progressive tab-switch warnings and triggers auto-submit on the 4th strike", () => {
    const s1 = evaluateTabSwitchStrike(1, 3);
    expect(s1.shouldAutoSubmit).toBe(false);
    expect(s1.remainingChances).toBe(2);
    expect(s1.warningMessage).toContain("2 chances remaining");

    const s2 = evaluateTabSwitchStrike(2, 3);
    expect(s2.shouldAutoSubmit).toBe(false);
    expect(s2.remainingChances).toBe(1);
    expect(s2.warningMessage).toContain("1 chance remaining");

    const s3 = evaluateTabSwitchStrike(3, 3);
    expect(s3.shouldAutoSubmit).toBe(false);
    expect(s3.remainingChances).toBe(0);
    expect(s3.warningMessage).toContain("Final Warning (3/3)");

    const s4 = evaluateTabSwitchStrike(4, 3);
    expect(s4.shouldAutoSubmit).toBe(true);
    expect(s4.remainingChances).toBe(0);
  });
});

describe("15. AI Vision Frame Analysis & Automated Risk Alerts", () => {
  it("detects covered/obstructed dark camera frames accurately", () => {
    const w = 32;
    const h = 24;
    const darkRgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < darkRgba.length; i += 4) {
      darkRgba[i] = 4;
      darkRgba[i + 1] = 4;
      darkRgba[i + 2] = 5;
      darkRgba[i + 3] = 255;
    }
    const darkMetrics = analyzeRgbaFramePixels(darkRgba, w, h);
    expect(isCameraObstructedMetrics(darkMetrics)).toBe(true);
  });

  it("distinguishes single face vs multiple faces and detects emissive phone screen clusters", () => {
    const w = 64;
    const h = 48;
    const frame = new Uint8ClampedArray(w * h * 4);
    // Neutral dark-gray background with mild variance
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const base = 40 + ((x + y) % 20);
        frame[idx] = base;
        frame[idx + 1] = base;
        frame[idx + 2] = base;
        frame[idx + 3] = 255;
      }
    }

    // Paint Face #1 on left (x: 4..18, y: 12..34) using warm skin RGB (210, 155, 125)
    for (let y = 12; y < 34; y++) {
      for (let x = 4; x < 18; x++) {
        const idx = (y * w + x) * 4;
        frame[idx] = 210;
        frame[idx + 1] = 155;
        frame[idx + 2] = 125;
      }
    }

    const oneFaceMetrics = analyzeRgbaFramePixels(frame, w, h);
    expect(isCameraObstructedMetrics(oneFaceMetrics)).toBe(false);
    expect(oneFaceMetrics.skinToneClusterCount).toBe(1);

    // Paint Face #2 separated on right (x: 44..58, y: 12..34)
    for (let y = 12; y < 34; y++) {
      for (let x = 44; x < 58; x++) {
        const idx = (y * w + x) * 4;
        frame[idx] = 210;
        frame[idx + 1] = 155;
        frame[idx + 2] = 125;
      }
    }

    // Paint bright cool-blue emissive phone display rectangle at bottom center (x: 24..38, y: 34..46)
    for (let y = 34; y < 46; y++) {
      for (let x = 24; x < 38; x++) {
        const idx = (y * w + x) * 4;
        frame[idx] = 225;
        frame[idx + 1] = 240;
        frame[idx + 2] = 255;
      }
    }

    const multiAndPhoneMetrics = analyzeRgbaFramePixels(frame, w, h);
    expect(multiAndPhoneMetrics.skinToneClusterCount).toBeGreaterThanOrEqual(2);
    expect(multiAndPhoneMetrics.phoneLikeScreenClusterDetected).toBe(true);
  });

  it("escalates candidate Risk Alerts to HIGH or CRITICAL on repeated suspicious activities", () => {
    const lowRisk = computeRiskAssessment({
      totalBlurEvents: 1,
      blockedPasteCount: 0,
      largePasteCount: 0,
      phoneCount: 0,
      faceViolationCount: 0,
      cameraObstructionCount: 0,
      prolongedTabAbsenceCount: 0,
      evidenceRecords: [],
    });
    expect(lowRisk.riskLevel).toBe("LOW");
    expect(lowRisk.isHighRiskAlert).toBe(false);

    const criticalRisk = computeRiskAssessment({
      totalBlurEvents: 2,
      blockedPasteCount: 1,
      largePasteCount: 0,
      phoneCount: 1,
      faceViolationCount: 1,
      cameraObstructionCount: 0,
      prolongedTabAbsenceCount: 1,
      evidenceRecords: [],
    });
    expect(criticalRisk.riskLevel).toBe("CRITICAL");
    expect(criticalRisk.isHighRiskAlert).toBe(true);
    expect(criticalRisk.reasons.length).toBeGreaterThanOrEqual(3);
  });
});
