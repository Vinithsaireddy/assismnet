import type {
  IntegrityEventEntity,
  IntegrityFlag,
  IntegritySummary,
  ParsedIntegrityEvent,
} from "@/types/assessment";

export const LARGE_PASTE_CHAR_THRESHOLD = 100;
export const EXCESSIVE_BLUR_THRESHOLD = 3;
export const EXPECTED_HEARTBEAT_INTERVAL_SECONDS = 30;

export interface FlagAnalysisResult {
  parsedEvents: ParsedIntegrityEvent[];
  summary: IntegritySummary;
}

/**
 * Parses raw IntegrityEvent records, handles corrupt JSON or invalid event types gracefully,
 * and computes review flags and aggregated statistics.
 */
export function analyzeIntegrityEvents(
  rawEvents: IntegrityEventEntity[],
  sessionTiming?: {
    startedAt: Date;
    endedAt: Date; // submittedAt or expiresAt or now
  }
): FlagAnalysisResult {
  // Sort chronologically by clientTimestamp, breaking ties with serverTimestamp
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
  const suspiciousSequenceEventIds: string[] = [];
  const corruptEventIds: string[] = [];

  const validTypes = new Set([
    "integrity_blur",
    "integrity_focus",
    "clipboard_paste",
    "snapshot",
  ]);

  let lastFocusState: "BLUR" | "FOCUS" | null = null;

  const parsedEvents: ParsedIntegrityEvent[] = sorted.map((ev) => {
    let parsedMeta: Record<string, unknown> | null = null;
    let isCorrupt = false;
    const flagReasons: string[] = [];

    // 1. Validate timestamp sanity
    const clientMs = new Date(ev.clientTimestamp).getTime();
    if (Number.isNaN(clientMs)) {
      isCorrupt = true;
      flagReasons.push("Malformed client timestamp");
    }

    // 2. Validate eventType
    if (!validTypes.has(ev.eventType)) {
      isCorrupt = true;
      flagReasons.push(`Unrecognized event type: ${String(ev.eventType)}`);
    }

    // 3. Parse JSON metadata safely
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

    // Categorize & inspect heuristics
    if (ev.eventType === "integrity_blur") {
      totalBlurEvents++;
      blurEventIds.push(ev.id);
      if (lastFocusState === "BLUR") {
        suspiciousSequenceEventIds.push(ev.id);
        flagReasons.push("Consecutive blur event without intermediate focus");
      }
      lastFocusState = "BLUR";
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

  const flags: IntegrityFlag[] = [];

  // Heuristic 1: More than 3 tab switches (integrity_blur > 3)
  if (totalBlurEvents > EXCESSIVE_BLUR_THRESHOLD) {
    flags.push({
      code: "EXCESSIVE_TAB_SWITCHES",
      severity: totalBlurEvents >= 6 ? "HIGH" : "MEDIUM",
      title: "Frequent Tab / Window Switches",
      description: `Candidate left the assessment workspace ${totalBlurEvents} times (threshold: > ${EXCESSIVE_BLUR_THRESHOLD}).`,
      relatedEventIds: blurEventIds,
    });
    // Mark those blur events beyond threshold as flagged in timeline if not already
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

  // Heuristic 2: Clipboard paste exceeding 100 characters or blocked external paste attempts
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

  // Heuristic 3: Missing expected heartbeat snapshots
  let hasMissingTelemetryWarning = false;
  if (sessionTiming) {
    const elapsedSeconds = Math.max(
      0,
      (sessionTiming.endedAt.getTime() - sessionTiming.startedAt.getTime()) /
        1000
    );
    // Only check if session ran for at least 75 seconds (expect at least 2 heartbeats at 30s intervals, allowing jitter)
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

  // Heuristic 4: Invalid or suspicious telemetry sequences
  if (suspiciousSequenceEventIds.length > 0) {
    flags.push({
      code: "SUSPICIOUS_SEQUENCE",
      severity: "LOW",
      title: "Irregular Focus/Blur Event Sequence",
      description: `${suspiciousSequenceEventIds.length} focus/blur state transition(s) arrived out of alternating order.`,
      relatedEventIds: suspiciousSequenceEventIds,
    });
  }

  // Heuristic 5: Corrupt or malformed telemetry payloads
  if (corruptEventIds.length > 0) {
    flags.push({
      code: "CORRUPT_METADATA",
      severity: "MEDIUM",
      title: "Malformed or Corrupt Telemetry Record",
      description: `${corruptEventIds.length} telemetry event(s) contained corrupt metadata or invalid attributes.`,
      relatedEventIds: corruptEventIds,
    });
  }

  const flaggedEventCount = parsedEvents.filter((e) => e.isFlagged).length;

  return {
    parsedEvents,
    summary: {
      totalEvents: parsedEvents.length,
      totalBlurEvents,
      totalFocusEvents,
      totalPasteEvents,
      totalSnapshotEvents,
      flaggedEventCount,
      flags,
      hasCorruptTelemetry: corruptEventIds.length > 0,
      hasMissingTelemetryWarning,
      corruptEventIds,
    },
  };
}
