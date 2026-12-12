import type {
  IntegrityEventType,
  TelemetryEventPayload,
} from "@/types/assessment";

export interface TelemetryQueueOptions {
  sessionId: string;
  sessionToken: string;
  endpoint?: string;
  batchIntervalMs?: number;
  maxBatchSize?: number;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  fetchImpl?: typeof fetch;
  onQueueStatusChange?: (status: {
    pendingCount: number;
    lastSyncError: string | null;
  }) => void;
}

/**
 * Generates a collision-resistant stable event ID without relying on Node-only crypto APIs.
 */
export function createStableEventId(prefix = "evt"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 11);
  const rand2 = Math.random().toString(36).slice(2, 11);
  return `${prefix}_${Date.now()}_${rand}_${rand2}`;
}

/**
 * Sanitizes paste telemetry metadata to strictly exclude clipboard contents.
 */
export function buildClipboardPastePayload(
  characterCount: number,
  targetLocation = "code_editor",
  extraMeta?: {
    blocked?: boolean;
    pasteSource?: "INTERNAL_EDITOR" | "EXTERNAL_BLOCKED";
  }
): TelemetryEventPayload {
  const safeCount = Number.isFinite(characterCount)
    ? Math.max(0, Math.floor(characterCount))
    : 0;
  return {
    id: createStableEventId("paste"),
    eventType: "clipboard_paste",
    clientTimestamp: new Date().toISOString(),
    metadata: {
      characterCount: safeCount,
      target: targetLocation,
      privacyRedacted: true,
      ...(extraMeta?.blocked !== undefined ? { blocked: extraMeta.blocked } : {}),
      ...(extraMeta?.pasteSource ? { pasteSource: extraMeta.pasteSource } : {}),
    },
  };
}

/**
 * Builds a periodic visual heartbeat event payload reflecting live camera/screen stream status.
 */
export function buildSyntheticSnapshotPayload(
  sequenceNumber: number,
  activeLanguage: string,
  streamHealth?: {
    cameraLive?: boolean;
    screenLive?: boolean;
  }
): TelemetryEventPayload {
  const camLive = streamHealth?.cameraLive ?? false;
  const scrLive = streamHealth?.screenLive ?? false;
  return {
    id: createStableEventId("snap"),
    eventType: "snapshot",
    clientTimestamp: new Date().toISOString(),
    metadata: {
      snapshotType: camLive
        ? "live_webcam_and_screen_heartbeat"
        : "synthetic_canvas_heartbeat",
      sequenceNumber,
      activeLanguage,
      frameResolution: "320x240",
      cameraLive: camLive,
      screenLive: scrLive,
      captureStatus: camLive && scrLive ? "LIVE_VERIFIED" : "FALLBACK_HEARTBEAT",
    },
  };
}

/**
 * Reliable client-side telemetry queue featuring:
 * - Stable event ID deduplication
 * - Rapid focus/blur transition coalescing / state deduplication
 * - Persistent storage backup during offline drops
 * - Automatic batching, exponential backoff retry, and online event flush
 */
export class TelemetryQueueManager {
  private queue: TelemetryEventPayload[] = [];
  private seenEventIds = new Set<string>();
  private lastFocusState: "FOCUS" | "BLUR" = "FOCUS";
  private lastFocusTransitionMs = 0;
  private isFlushing = false;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private retryDelayMs = 2000;
  private retryTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private lastSyncError: string | null = null;
  private readonly storageKey: string;
  private readonly endpoint: string;
  private readonly batchIntervalMs: number;
  private readonly maxBatchSize: number;
  private readonly storage: Pick<
    Storage,
    "getItem" | "setItem" | "removeItem"
  > | null;
  private readonly fetchFn: typeof fetch;
  private readonly handleOnlineBound: () => void;

  constructor(private readonly options: TelemetryQueueOptions) {
    this.endpoint = options.endpoint ?? "/api/sessions/events";
    this.batchIntervalMs = options.batchIntervalMs ?? 3000;
    this.maxBatchSize = options.maxBatchSize ?? 25;
    this.storageKey = `proctor_telemetry_queue_${options.sessionId}`;
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof window !== "undefined"
        ? window.localStorage
        : null;
    this.fetchFn =
      options.fetchImpl ??
      ((...args: Parameters<typeof fetch>) => fetch(...args));
    this.handleOnlineBound = () => {
      void this.flush();
    };

    this.restoreFromStorage();
  }

  start(): void {
    if (this.timerId) return;
    this.timerId = setInterval(() => {
      void this.flush();
    }, this.batchIntervalMs);

    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnlineBound);
    }

    if (this.queue.length > 0) {
      void this.flush();
    }
  }

  stop(): void {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.retryTimeoutId) {
      clearTimeout(this.retryTimeoutId);
      this.retryTimeoutId = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleOnlineBound);
    }
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  /**
   * Records a focus/blur transition while preventing duplicate consecutive blur-blur or focus-focus
   * caused by browser firing both window.blur and document.visibilitychange simultaneously.
   */
  recordFocusChange(
    type: "integrity_blur" | "integrity_focus",
    source: string
  ): TelemetryEventPayload | null {
    const targetState = type === "integrity_blur" ? "BLUR" : "FOCUS";
    const nowMs = Date.now();

    // Prevent duplicate state emission when window.blur and visibilitychange fire together
    if (this.lastFocusState === targetState) {
      return null;
    }

    this.lastFocusState = targetState;
    this.lastFocusTransitionMs = nowMs;

    const event: TelemetryEventPayload = {
      id: createStableEventId(type === "integrity_blur" ? "blur" : "focus"),
      eventType: type,
      clientTimestamp: new Date(nowMs).toISOString(),
      metadata: {
        triggerSource: source,
        visibilityState:
          typeof document !== "undefined" ? document.visibilityState : "unknown",
      },
    };

    this.enqueue(event);
    return event;
  }

  enqueue(event: TelemetryEventPayload): boolean {
    try {
      if (!event?.id || this.seenEventIds.has(event.id)) {
        return false;
      }
      const validTypes: IntegrityEventType[] = [
        "integrity_blur",
        "integrity_focus",
        "clipboard_paste",
        "snapshot",
      ];
      if (!validTypes.includes(event.eventType)) {
        return false;
      }

      this.seenEventIds.add(event.id);
      this.queue.push(event);
      this.persistToStorage();
      this.notifyStatus();

      if (this.queue.length >= 5) {
        void this.flush();
      }
      return true;
    } catch {
      // Telemetry failure must never crash the candidate coding assessment
      return false;
    }
  }

  async flush(): Promise<boolean> {
    if (this.isFlushing || this.queue.length === 0) {
      return true;
    }

    this.isFlushing = true;
    const batch = this.queue.slice(0, this.maxBatchSize);

    try {
      const response = await this.fetchFn(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId: this.options.sessionId,
          sessionToken: this.options.sessionToken,
          events: batch,
        }),
      });

      if (response.ok) {
        const sentIds = new Set(batch.map((b) => b.id));
        this.queue = this.queue.filter((item) => !sentIds.has(item.id));
        this.retryDelayMs = 2000;
        this.lastSyncError = null;
        this.persistToStorage();
        this.notifyStatus();
        this.isFlushing = false;

        // If more items remain in queue, flush next chunk
        if (this.queue.length > 0) {
          return this.flush();
        }
        return true;
      }

      // Non-retryable client authorization / window closed errors: stop infinite retries
      if (response.status === 401 || response.status === 404 || response.status === 410) {
        this.lastSyncError = `Telemetry rejected (${response.status})`;
        this.notifyStatus();
        this.isFlushing = false;
        return false;
      }

      throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      this.lastSyncError =
        err instanceof Error ? err.message : "Network connection offline";
      this.notifyStatus();
      this.scheduleRetry();
      this.isFlushing = false;
      return false;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimeoutId) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(30_000, this.retryDelayMs * 2);
    this.retryTimeoutId = setTimeout(() => {
      this.retryTimeoutId = null;
      void this.flush();
    }, delay);
  }

  private persistToStorage(): void {
    if (!this.storage) return;
    try {
      if (this.queue.length === 0) {
        this.storage.removeItem(this.storageKey);
      } else {
        this.storage.setItem(this.storageKey, JSON.stringify(this.queue));
      }
    } catch {
      // Ignore storage quota issues silently
    }
  }

  private restoreFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.id === "string" && !this.seenEventIds.has(item.id)) {
            this.seenEventIds.add(item.id);
            this.queue.push(item as TelemetryEventPayload);
          }
        }
      }
    } catch {
      // Ignore corrupt localStorage cache
    }
  }

  private notifyStatus(): void {
    this.options.onQueueStatusChange?.({
      pendingCount: this.queue.length,
      lastSyncError: this.lastSyncError,
    });
  }
}
