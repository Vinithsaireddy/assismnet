import type {
  EvidenceRecordEntity,
  IntegrityEventEntity,
  IntegrityFlag,
  IntegritySummary,
  ParsedIntegrityEvent,
  RiskAssessment,
  RiskLevel,
} from "@/types/assessment";

export const LARGE_PASTE_CHAR_THRESHOLD = 100;
export const EXCESSIVE_BLUR_THRESHOLD = 3;
export const EXPECTED_HEARTBEAT_INTERVAL_SECONDS = 30;

export interface FlagAnalysisResult {
  parsedEvents: ParsedIntegrityEvent[];
  summary: IntegritySummary;
}

/**
 * Computes an automated Risk Alert classification (LOW | MODERATE | HIGH | CRITICAL)
 * based on suspicious telemetry events and captured visual/video evidence records,
 * enabling assessors to immediately prioritize repeated suspicious activities.
 */
export function computeRiskAssessment(params: {
  totalBlurEvents: number;
  blockedPasteCount: number;
  largePasteCount: number;
  phoneCount: number;
  faceViolationCount: number;
  cameraObstructionCount: number;
  prolongedTabAbsenceCount: number;
  evidenceRecords: EvidenceRecordEntity[];
}): RiskAssessment {
  let score = 0;
  const reasons: string[] = [];

  if (params.phoneCount > 0) {
    score += 45 + (params.phoneCount - 1) * 20;
    reasons.push(`Mobile phone detected (${params.phoneCount}x)`);
  }

  if (params.prolongedTabAbsenceCount > 0) {
    score += 35 + (params.prolongedTabAbsenceCount - 1) * 15;
    reasons.push(
      `Prolonged tab absence >5s (${params.prolongedTabAbsenceCount}x)`
    );
  }

  if (params.faceViolationCount > 0) {
    score += 25 + (params.faceViolationCount - 1) * 15;
    reasons.push(
      `Face missing or multiple faces (${params.faceViolationCount}x)`
    );
  }

  if (params.cameraObstructionCount > 0) {
    score += 25 + (params.cameraObstructionCount - 1) * 15;
    reasons.push(`Camera obstructed (${params.cameraObstructionCount}x)`);
  }

  if (params.blockedPasteCount > 0 || params.largePasteCount > 0) {
    const pCount = Math.max(params.blockedPasteCount, params.largePasteCount);
    score += 25 + (pCount - 1) * 10;
    reasons.push(`External copy-paste attempt (${pCount}x)`);
  }

  if (params.totalBlurEvents > 0) {
    score += params.totalBlurEvents * 10;
    if (params.totalBlurEvents > EXCESSIVE_BLUR_THRESHOLD) {
      reasons.push(`Repeated tab switching (${params.totalBlurEvents}x)`);
    }
  }

  // Factor in direct evidence records if any arrived independently of telemetry count
  const recordingCount = params.evidenceRecords.filter(
    (e) => e.mediaType === "SCREEN_RECORDING"
  ).length;
  if (recordingCount > 0 && params.prolongedTabAbsenceCount === 0) {
    score += 35;
    reasons.push(`Suspicious screen recording captured (${recordingCount}x)`);
  }

  const clampedScore = Math.min(100, score);

  let riskLevel: RiskLevel = "LOW";
  if (clampedScore >= 75) {
    riskLevel = "CRITICAL";
  } else if (clampedScore >= 45) {
    riskLevel = "HIGH";
  } else if (clampedScore >= 20) {
    riskLevel = "MODERATE";
  }

  const totalSuspiciousIncidents =
    params.phoneCount +
    params.faceViolationCount +
    params.cameraObstructionCount +
    params.prolongedTabAbsenceCount +
    params.blockedPasteCount +
    (params.totalBlurEvents > EXCESSIVE_BLUR_THRESHOLD ? 1 : 0);

  const isHighRiskAlert =
    riskLevel === "HIGH" ||
    riskLevel === "CRITICAL" ||
    totalSuspiciousIncidents >= 2;

  return {
    riskLevel,
    riskScore: clampedScore,
    isHighRiskAlert,
    reasons,
  };
}

/**
 * Parses raw IntegrityEvent and EvidenceRecord entries, handles corrupt JSON gracefully,
 * and computes review flags, evidence totals, and automated Risk Alert levels.
 */
export function analyzeIntegrityEvents(
  rawEvents: IntegrityEventEntity[],
  sessionTiming?: {
    startedAt: Date;
    endedAt: Date;
  },
  evidenceRecords: EvidenceRecordEntity[] = []
): FlagAnalysisResult {
  const sorted = [...rawEvents].sort((a, b) => {
    const tA = new Date(a.clientTimestamp).getTime();
    const tB = new Date(b.clientTimestamp).getTime();
    if (!Number.isNaN(tA) && !Number.isNaN(tB) && tA !== tB) {
      return tA - tB;
    }
    return (
      new Date(a.serverTimestamp).getTime() -
      new Date(b.serverTimestamp).getTime()
    );
  });

  let totalBlurEvents = 0;
  let totalFocusEvents = 0;
  let totalPasteEvents = 0;
  let totalSnapshotEvents = 0;

  const blurEventIds: string[] = [];
  const largePasteEventIds: string[] = [];
  const blockedExternalPasteIds: string[] = [];
  const phoneEventIds: string[] = [];
  const faceViolationEventIds: string[] = [];
  const cameraObstructionEventIds: string[] = [];
  const prolongedTabEventIds: string[] = [];
  const suspiciousSequenceEventIds: string[] = [];
  const corruptEventIds: string[] = [];

  const validTypes = new Set([
    "integrity_blur",
    "integrity_focus",
    "clipboard_paste",
    "snapshot",
    "phone_detected",
    "face_missing",
    "multiple_faces",
    "camera_obstructed",
    "multiple_tabs_detected",
    "prolonged_tab_away",
  ]);

  let lastFocusState: "BLUR" | "FOCUS" | null = null;

  const parsedEvents: ParsedIntegrityEvent[] = sorted.map((ev) => {
    let parsedMeta: Record<string, unknown> | null = null;
    let isCorrupt = false;
    const flagReasons: string[] = [];

    const clientMs = new Date(ev.clientTimestamp).getTime();
    if (Number.isNaN(clientMs)) {
      isCorrupt = true;
      flagReasons.push("Malformed client timestamp");
    }

    if (!validTypes.has(ev.eventType)) {
      isCorrupt = true;
      flagReasons.push(`Unrecognized event type: ${String(ev.eventType)}`);
    }

    try {
      const parsed = JSON.parse(ev.metadata || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        parsedMeta = parsed as Record<string, unknown>;
      } else {
        isCorrupt = true;
        flagReasons.push("Metadata is not a JSON object");
      }
    } catch {
      isCorrupt = true;
      flagReasons.push("Corrupt JSON metadata payload");
    }

    if (isCorrupt) {
      corruptEventIds.push(ev.id);
    }

    if (ev.eventType === "integrity_blur") {
      totalBlurEvents++;
      blurEventIds.push(ev.id);
      if (lastFocusState === "BLUR") {
        suspiciousSequenceEventIds.push(ev.id);
        flagReasons.push("Consecutive blur event without intermediate focus");
      }
      lastFocusState = "BLUR";
    } else if (ev.eventType === "multiple_tabs_detected") {
      totalBlurEvents++;
      blurEventIds.push(ev.id);
      flagReasons.push(
        "Multiple active exam tabs or cross-tab visibility violation detected"
      );
    } else if (ev.eventType === "integrity_focus") {
      totalFocusEvents++;
      if (lastFocusState === "FOCUS") {
        suspiciousSequenceEventIds.push(ev.id);
        flagReasons.push("Consecutive focus event without preceding blur");
      }
      lastFocusState = "FOCUS";
    } else if (ev.eventType === "clipboard_paste") {
      totalPasteEvents++;
      const charCount = Number(parsedMeta?.characterCount ?? 0);
      const isBlockedExternal =
        parsedMeta?.blocked === true ||
        parsedMeta?.pasteSource === "EXTERNAL_BLOCKED";

      if (Number.isNaN(charCount) || charCount < 0) {
        isCorrupt = true;
        if (!corruptEventIds.includes(ev.id)) {
          corruptEventIds.push(ev.id);
        }
        flagReasons.push("Invalid paste characterCount metadata");
      } else {
        if (isBlockedExternal) {
          blockedExternalPasteIds.push(ev.id);
          flagReasons.push(
            `Blocked external clipboard paste attempt (${charCount} characters)`
          );
        }
        if (charCount > LARGE_PASTE_CHAR_THRESHOLD) {
          largePasteEventIds.push(ev.id);
          flagReasons.push(
            `Large clipboard paste (${charCount} characters > ${LARGE_PASTE_CHAR_THRESHOLD})`
          );
        }
      }
    } else if (ev.eventType === "snapshot") {
      totalSnapshotEvents++;
    } else if (ev.eventType === "phone_detected") {
      phoneEventIds.push(ev.id);
      flagReasons.push(
        `Mobile phone detected in camera feed (confidence: ${String(
          parsedMeta?.confidence ?? "high"
        )})`
      );
    } else if (
      ev.eventType === "face_missing" ||
      ev.eventType === "multiple_faces"
    ) {
      faceViolationEventIds.push(ev.id);
      flagReasons.push(
        ev.eventType === "multiple_faces"
          ? `Multiple faces detected in camera feed (${String(
              parsedMeta?.faceCount ?? "2+"
            )} faces)`
          : "Candidate face disappeared from camera frame"
      );
    } else if (ev.eventType === "camera_obstructed") {
      cameraObstructionEventIds.push(ev.id);
      flagReasons.push(
        "Camera lens obstructed, covered, or extremely low visibility"
      );
    } else if (ev.eventType === "prolonged_tab_away") {
      prolongedTabEventIds.push(ev.id);
      flagReasons.push(
        `Candidate away from examination tab > 5 seconds (${String(
          parsedMeta?.awayDurationSeconds ?? ">=5"
        )}s)`
      );
    }

    return {
      id: ev.id,
      sessionId: ev.sessionId,
      eventType: ev.eventType,
      clientTimestamp: Number.isNaN(clientMs)
        ? new Date(ev.serverTimestamp).toISOString()
        : new Date(ev.clientTimestamp).toISOString(),
      serverTimestamp: new Date(ev.serverTimestamp).toISOString(),
      metadata: parsedMeta,
      isCorrupt,
      isFlagged: flagReasons.length > 0,
      flagReasons,
    };
  });

  // Also count evidence-backed violations in case evidence records exist directly
  const evidencePhones = evidenceRecords.filter(
    (e) => e.violationType === "PHONE_DETECTED"
  ).length;
  const evidenceFaces = evidenceRecords.filter(
    (e) =>
      e.violationType === "FACE_MISSING" || e.violationType === "MULTIPLE_FACES"
  ).length;
  const evidenceObstructed = evidenceRecords.filter(
    (e) => e.violationType === "CAMERA_OBSTRUCTED"
  ).length;
  const evidenceProlongedTab = evidenceRecords.filter(
    (e) =>
      e.violationType === "PROLONGED_TAB_SWITCH_RECORDING" ||
      e.violationType === "PROLONGED_TAB_RETURN_SNAPSHOT"
  ).length;

  const totalPhoneViolations = Math.max(phoneEventIds.length, evidencePhones);
  const totalFaceViolations = Math.max(
    faceViolationEventIds.length,
    evidenceFaces
  );
  const totalCameraObstructions = Math.max(
    cameraObstructionEventIds.length,
    evidenceObstructed
  );
  const totalProlongedTabAbsences = Math.max(
    prolongedTabEventIds.length,
    evidenceProlongedTab
  );

  const flags: IntegrityFlag[] = [];

  if (totalPhoneViolations > 0) {
    flags.push({
      code: "PHONE_DETECTED_FLAG",
      severity: "HIGH",
      title: "Mobile Phone Detected in Camera Feed",
      description: `Automated vision monitor detected a mobile device ${totalPhoneViolations} time(s) and attached snapshot evidence.`,
      relatedEventIds: phoneEventIds,
    });
  }

  if (totalFaceViolations > 0) {
    flags.push({
      code: "FACE_VIOLATION_FLAG",
      severity: "HIGH",
      title: "Face Missing or Multiple Faces Detected",
      description: `Face presence monitor captured ${totalFaceViolations} face anomaly incident(s) (missing face or multiple people in frame).`,
      relatedEventIds: faceViolationEventIds,
    });
  }

  if (totalCameraObstructions > 0) {
    flags.push({
      code: "CAMERA_OBSTRUCTED_FLAG",
      severity: "MEDIUM",
      title: "Camera Lens Obstructed / Covered",
      description: `Webcam frame brightness/variance analysis detected ${totalCameraObstructions} camera obstruction incident(s).`,
      relatedEventIds: cameraObstructionEventIds,
    });
  }

  if (totalProlongedTabAbsences > 0) {
    flags.push({
      code: "PROLONGED_TAB_ABSENCE_FLAG",
      severity: "HIGH",
      title: "Prolonged Tab Switch (> 5 Seconds) & Recording",
      description: `Candidate remained away from the exam tab for over 5 seconds (${totalProlongedTabAbsences} incident(s)); screen recording & return snapshot triggered.`,
      relatedEventIds: prolongedTabEventIds,
    });
  }

  if (totalBlurEvents > EXCESSIVE_BLUR_THRESHOLD) {
    flags.push({
      code: "EXCESSIVE_TAB_SWITCHES",
      severity: totalBlurEvents >= 4 ? "HIGH" : "MEDIUM",
      title: "Frequent Tab / Window Switches",
      description: `Candidate left the assessment workspace ${totalBlurEvents} times (threshold: > ${EXCESSIVE_BLUR_THRESHOLD}).`,
      relatedEventIds: blurEventIds,
    });
    blurEventIds.slice(EXCESSIVE_BLUR_THRESHOLD).forEach((id) => {
      const target = parsedEvents.find((p) => p.id === id);
      if (target) {
        target.isFlagged = true;
        if (
          !target.flagReasons.some((r) => r.includes("Exceeded tab switch"))
        ) {
          target.flagReasons.push(
            `Exceeded tab switch review threshold (> ${EXCESSIVE_BLUR_THRESHOLD})`
          );
        }
      }
    });
  }

  if (largePasteEventIds.length > 0 || blockedExternalPasteIds.length > 0) {
    const combinedIds = Array.from(
      new Set([...largePasteEventIds, ...blockedExternalPasteIds])
    );
    flags.push({
      code: "LARGE_CLIPBOARD_PASTE",
      severity: "HIGH",
      title:
        blockedExternalPasteIds.length > 0
          ? "Blocked External Copy-Paste Attempt Detected"
          : "Large External Code Paste Detected",
      description:
        blockedExternalPasteIds.length > 0
          ? `${blockedExternalPasteIds.length} external clipboard paste attempt(s) were blocked (${largePasteEventIds.length} exceeded ${LARGE_PASTE_CHAR_THRESHOLD} chars).`
          : `${largePasteEventIds.length} paste event(s) exceeded ${LARGE_PASTE_CHAR_THRESHOLD} characters.`,
      relatedEventIds: combinedIds,
    });
  }

  let hasMissingTelemetryWarning = false;
  if (sessionTiming) {
    const elapsedSeconds = Math.max(
      0,
      (sessionTiming.endedAt.getTime() - sessionTiming.startedAt.getTime()) /
        1000
    );
    if (elapsedSeconds >= 75) {
      const expectedMinimumHeartbeats = Math.max(
        1,
        Math.floor(elapsedSeconds / (EXPECTED_HEARTBEAT_INTERVAL_SECONDS * 2))
      );
      if (totalSnapshotEvents < expectedMinimumHeartbeats) {
        hasMissingTelemetryWarning = true;
        flags.push({
          code: "MISSING_HEARTBEATS",
          severity: "MEDIUM",
          title: "Missing Periodic Visual Heartbeats",
          description: `Expected at least ${expectedMinimumHeartbeats} periodic 30s heartbeat snapshot(s) over ${Math.round(
            elapsedSeconds
          )}s elapsed time, but received ${totalSnapshotEvents}.`,
          relatedEventIds: [],
        });
      }
    }
  }

  if (suspiciousSequenceEventIds.length > 0) {
    flags.push({
      code: "SUSPICIOUS_SEQUENCE",
      severity: "LOW",
      title: "Irregular Focus/Blur Event Sequence",
      description: `${suspiciousSequenceEventIds.length} focus/blur state transition(s) arrived out of alternating order.`,
      relatedEventIds: suspiciousSequenceEventIds,
    });
  }

  if (corruptEventIds.length > 0) {
    flags.push({
      code: "CORRUPT_METADATA",
      severity: "MEDIUM",
      title: "Malformed or Corrupt Telemetry Record",
      description: `${corruptEventIds.length} telemetry event(s) contained corrupt metadata or invalid attributes.`,
      relatedEventIds: corruptEventIds,
    });
  }

  const risk = computeRiskAssessment({
    totalBlurEvents,
    blockedPasteCount: blockedExternalPasteIds.length,
    largePasteCount: largePasteEventIds.length,
    phoneCount: totalPhoneViolations,
    faceViolationCount: totalFaceViolations,
    cameraObstructionCount: totalCameraObstructions,
    prolongedTabAbsenceCount: totalProlongedTabAbsences,
    evidenceRecords,
  });

  if (risk.isHighRiskAlert && flags.length >= 2) {
    flags.push({
      code: "REPEATED_SUSPICIOUS_ACTIVITY",
      severity: "HIGH",
      title: `Repeated Suspicious Activity (${risk.riskLevel} RISK)`,
      description: `Multiple integrity anomalies recorded across this session (Risk Score: ${risk.riskScore}/100). Immediate assessor evidence review recommended.`,
      relatedEventIds: [],
    });
  }

  const flaggedEventCount = parsedEvents.filter((e) => e.isFlagged).length;
  const totalSnapshotEvidenceCount = evidenceRecords.filter(
    (e) => e.mediaType === "SNAPSHOT"
  ).length;
  const totalRecordingEvidenceCount = evidenceRecords.filter(
    (e) => e.mediaType === "SCREEN_RECORDING"
  ).length;

  return {
    parsedEvents,
    summary: {
      totalEvents: parsedEvents.length,
      totalBlurEvents,
      totalFocusEvents,
      totalPasteEvents,
      totalSnapshotEvents,
      totalPhoneViolations,
      totalFaceViolations,
      totalCameraObstructions,
      totalProlongedTabAbsences,
      totalEvidenceCount: evidenceRecords.length,
      totalSnapshotEvidenceCount,
      totalRecordingEvidenceCount,
      flaggedEventCount,
      flags,
      risk,
      hasCorruptTelemetry: corruptEventIds.length > 0,
      hasMissingTelemetryWarning,
      corruptEventIds,
    },
  };
}
