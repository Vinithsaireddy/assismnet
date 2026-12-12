import { createStableEventId } from "@/lib/telemetry/queue";
import type { EvidenceMediaType, ViolationType } from "@/types/assessment";

export interface FrameVisionMetrics {
  meanBrightness: number; // 0..255
  luminanceStdDev: number; // 0..128
  skinToneClusterCount: number; // Estimated distinct facial skin-tone regions
  phoneLikeScreenClusterDetected: boolean; // High-contrast emissive rectangular screen region
}

/**
 * Pure pixel-level canvas frame analyzer providing deterministic, zero-network-latency fallback
 * vision metrics for:
 * 1. Camera obstruction (covered lens / near-zero brightness or flat uniform variance)
 * 2. Face disappearance & multiple faces (connected skin-tone region clustering when FaceDetector API is absent)
 * 3. Emissive mobile phone screen glow / rectangular bezel contrast in peripheral camera zones
 */
export function analyzeRgbaFramePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): FrameVisionMetrics {
  const totalPixels = Math.max(1, width * height);
  if (rgba.length < totalPixels * 4 || width < 8 || height < 8) {
    return {
      meanBrightness: 0,
      luminanceStdDev: 0,
      skinToneClusterCount: 0,
      phoneLikeScreenClusterDetected: false,
    };
  }

  let lumSum = 0;
  let lumSqSum = 0;

  // Divide frame into an 8x6 coarse spatial grid to count distinct facial skin clusters and emissive phone rectangles
  const gridCols = 8;
  const gridRows = 6;
  const skinGrid = new Int32Array(gridCols * gridRows);
  const brightBlueScreenGrid = new Int32Array(gridCols * gridRows);
  const cellPixelCapacity = Math.max(1, Math.floor(totalPixels / (gridCols * gridRows)));

  for (let y = 0; y < height; y++) {
    const gy = Math.min(gridRows - 1, Math.floor((y * gridRows) / height));
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += lum;
      lumSqSum += lum * lum;

      const gx = Math.min(gridCols - 1, Math.floor((x * gridCols) / width));
      const cellIdx = gy * gridCols + gx;

      // YCbCr skin-chrominance rule (works across diverse human skin tones)
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (lum > 45 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
        skinGrid[cellIdx]++;
      }

      // High-luminance cool-blue/white emissive OLED/LCD phone display signature surrounded by dark bezel
      if (lum > 210 && b > 195 && b >= r - 15) {
        brightBlueScreenGrid[cellIdx]++;
      }
    }
  }

  const meanBrightness = lumSum / totalPixels;
  const variance = Math.max(0, lumSqSum / totalPixels - meanBrightness * meanBrightness);
  const luminanceStdDev = Math.sqrt(variance);

  // Connected components over skinGrid cells exceeding 22% skin density -> counts distinct faces
  const skinActive = new Uint8Array(gridCols * gridRows);
  const skinThreshold = Math.max(4, Math.floor(cellPixelCapacity * 0.22));
  for (let i = 0; i < skinGrid.length; i++) {
    if (skinGrid[i] >= skinThreshold) {
      skinActive[i] = 1;
    }
  }

  const visited = new Uint8Array(gridCols * gridRows);
  let skinClusters = 0;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const start = r * gridCols + c;
      if (skinActive[start] && !visited[start]) {
        skinClusters++;
        const stack = [start];
        visited[start] = 1;
        while (stack.length > 0) {
          const curr = stack.pop()!;
          const cr = Math.floor(curr / gridCols);
          const cc = curr % gridCols;
          const neighbors = [
            [cr - 1, cc],
            [cr + 1, cc],
            [cr, cc - 1],
            [cr, cc + 1],
          ];
          for (const [nr, nc] of neighbors) {
            if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols) {
              const nIdx = nr * gridCols + nc;
              if (skinActive[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                stack.push(nIdx);
              }
            }
          }
        }
      }
    }
  }

  // Phone-like emissive cluster check: localized bright screen cells (1 to 8 cells, not the whole background wall)
  const emissiveThreshold = Math.max(4, Math.floor(cellPixelCapacity * 0.45));
  let emissiveCells = 0;
  for (let i = 0; i < brightBlueScreenGrid.length; i++) {
    if (brightBlueScreenGrid[i] >= emissiveThreshold) {
      emissiveCells++;
    }
  }
  const phoneLikeScreenClusterDetected =
    emissiveCells >= 2 && emissiveCells <= 8 && luminanceStdDev > 35;

  return {
    meanBrightness,
    luminanceStdDev,
    skinToneClusterCount: skinClusters,
    phoneLikeScreenClusterDetected,
  };
}

export function isCameraObstructedMetrics(metrics: FrameVisionMetrics): boolean {
  // Covered camera (black/dark < 16 brightness) OR completely blurred/taped flat solid color (stdDev < 4.5)
  return metrics.meanBrightness < 16 || metrics.luminanceStdDev < 4.5;
}

/**
 * Captures a timestamp-watermarked JPEG snapshot data URL from a live HTMLVideoElement or MediaStream,
 * or synthesizes a diagnostic browser-state evidence card when capturing tab-switch metadata.
 */
export function captureSnapshotFromVideoOrFallback(options: {
  videoElement?: HTMLVideoElement | null;
  violationLabel: string;
  candidateName: string;
  sessionId: string;
  extraOverlayLines?: string[];
}): string {
  if (typeof document === "undefined") {
    return "";
  }

  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const video = options.videoElement;
  const hasLiveFrame =
    video &&
    video.readyState >= 2 &&
    video.videoWidth > 0 &&
    video.videoHeight > 0;

  if (hasLiveFrame) {
    ctx.drawImage(video!, 0, 0, canvas.width, canvas.height);
  } else {
    // Diagnostic evidence frame when video element is temporarily hidden/unavailable
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "14px monospace";
    ctx.fillText("BROWSER / CAMERA EVIDENCE SNAPSHOT", 28, 150);
  }

  // Top forensic watermark bar
  ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
  ctx.fillRect(0, 0, canvas.width, 54);

  ctx.fillStyle = "#f43f5e";
  ctx.font = "bold 13px monospace";
  ctx.fillText(`VIOLATION: ${options.violationLabel}`, 12, 20);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "11px monospace";
  ctx.fillText(
    `${new Date().toISOString()} | Sess: ${options.sessionId.slice(0, 8)}`,
    12,
    40
  );

  if (options.extraOverlayLines && options.extraOverlayLines.length > 0) {
    const boxHeight = options.extraOverlayLines.length * 18 + 14;
    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    ctx.fillRect(0, canvas.height - boxHeight, canvas.width, boxHeight);
    ctx.fillStyle = "#fcd34d";
    ctx.font = "11px monospace";
    options.extraOverlayLines.forEach((line, idx) => {
      ctx.fillText(
        line.slice(0, 62),
        12,
        canvas.height - boxHeight + 18 + idx * 18
      );
    });
  }

  return canvas.toDataURL("image/jpeg", 0.82);
}

/**
 * Records a short WebM video clip (default 4 seconds) from the active screen-share MediaStream
 * (or camera fallback if screen track ended) using MediaRecorder when a candidate stays away
 * from the examination tab for more than 5 seconds.
 */
export async function recordShortScreenClip(
  stream: MediaStream,
  durationMs = 4000
): Promise<{ base64Data: string; mimeType: string; durationMs: number } | null> {
  if (
    typeof window === "undefined" ||
    typeof MediaRecorder === "undefined" ||
    !stream
  ) {
    return null;
  }

  const liveTracks = stream
    .getVideoTracks()
    .filter((t) => t.readyState === "live");
  if (liveTracks.length === 0) {
    return null;
  }

  const preferredMimes = [
    "video/webm;codecs=vp8",
    "video/webm;codecs=vp9",
    "video/webm",
    "video/mp4",
  ];
  const selectedMime =
    preferredMimes.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }) || "";

  return new Promise((resolve) => {
    try {
      const chunks: BlobPart[] = [];
      const startedMs = Date.now();
      const recorder = selectedMime
        ? new MediaRecorder(stream, {
            mimeType: selectedMime,
            videoBitsPerSecond: 350_000,
          })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onerror = () => {
        resolve(null);
      };

      recorder.onstop = () => {
        const actualDuration = Math.max(500, Date.now() - startedMs);
        const finalMime = (recorder.mimeType || "video/webm")
          .split(";")[0]
          .trim();
        const blob = new Blob(chunks, { type: finalMime || "video/webm" });
        if (blob.size === 0) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === "string") {
            resolve({
              base64Data: reader.result,
              mimeType: finalMime || "video/webm",
              durationMs: actualDuration,
            });
          } else {
            resolve(null);
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      };

      recorder.start(500);
      setTimeout(() => {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      }, durationMs);
    } catch {
      resolve(null);
    }
  });
}

export interface UploadEvidenceClientParams {
  sessionId: string;
  sessionToken: string;
  violationType: ViolationType;
  mediaType: EvidenceMediaType;
  mimeType: string;
  base64Data: string;
  durationMs?: number | null;
  metadata?: Record<string, unknown>;
}

/**
 * Non-blocking client evidence uploader with single retry so camera/screen captures
 * never interrupt or freeze the candidate's coding experience.
 */
export async function uploadEvidenceArtifact(
  params: UploadEvidenceClientParams
): Promise<string | null> {
  if (!params.base64Data || !params.sessionToken) return null;

  const evidenceId = createStableEventId("evd");
  const payload = {
    id: evidenceId,
    sessionId: params.sessionId,
    sessionToken: params.sessionToken,
    violationType: params.violationType,
    mediaType: params.mediaType,
    mimeType: params.mimeType,
    base64Data: params.base64Data,
    durationMs: params.durationMs ?? null,
    clientTimestamp: new Date().toISOString(),
    metadata: params.metadata ?? {},
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/sessions/evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        return evidenceId;
      }
      if (res.status === 401 || res.status === 404 || res.status === 410) {
        return null;
      }
    } catch {
      // Retry once after short backoff
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  return null;
}

export const PROLONGED_TAB_AWAY_THRESHOLD_MS = 5000; // 5 seconds per specification
