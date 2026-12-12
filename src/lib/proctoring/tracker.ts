import { vision as v, type Sample, type VisionKind } from "@/config/vision";
import type { ProctoringConfig } from "@/config/proctoring";
import { distance, iou, type Detection } from "./yolo";

export type Alert = { kind: VisionKind; confidence: number; reason: string };
export class Track {
  last = 0;
  busy = false;
  private episodes = new Map<string, number>();
  private sent = new Map<string, number>();
  private history: (Detection | null)[] = [];
  private first: number | null = null;
  private multi: {
    start: number;
    last: number;
    hits: number;
    total: number;
  } | null = null;
  private previous: Detection | null = null;
  update(now: number, s: Sample, p: ProctoringConfig, d: Detection | null) {
    if (now - this.last > v.maxGap) {
      this.history = [];
      this.first = null;
      this.previous = null;
      this.episodes.clear();
      this.multi = null;
    }
    this.last = now;
    const alerts: Alert[] = [];
    const emit = (kind: VisionKind, confidence: number, reason: string) => {
      const key = kind.startsWith("PHONE") ? "PHONE" : kind;
      if (now - (this.sent.get(key) ?? -Infinity) < v.cooldown) return;
      this.sent.set(key, now);
      alerts.push({ kind, confidence, reason });
    };
    const sustain = (
      kind: VisionKind,
      test: boolean,
      seconds: number,
      reason: string,
    ) => {
      if (!test) {
        this.episodes.delete(kind);
        return;
      }
      const start = this.episodes.get(kind) ?? now;
      this.episodes.set(kind, start);
      if (now - start >= seconds * 1000)
        emit(
          kind,
          v.faceConfidence,
          reason +
            " for " +
            Math.floor((now - start) / 1000) +
            "s. Review only.",
        );
    };
    sustain(
      "NO_FACE",
      p.face.enabled && s.faces === 0,
      p.face.sustainedSeconds,
      "No clear face",
    );
    // A brief landmark dropout should not erase an otherwise sustained second face.
    if (
      !p.face.enabled ||
      s.faces === null ||
      (this.multi && now - this.multi.last > v.multiGap)
    )
      this.multi = null;
    if (p.face.enabled && (s.faces ?? 0) > 1) {
      const m = (this.multi ??= { start: now, last: now, hits: 0, total: 0 });
      m.last = now;
      m.hits++;
      m.total++;
      const duration = (now - m.start) / 1000;
      if (
        duration >= p.face.sustainedSeconds &&
        m.hits / m.total >= v.multiCoverage
      )
        emit(
          "MULTIPLE_FACES",
          v.faceConfidence,
          `${s.faces} faces visible in the current frame. Multiple faces in ${m.hits}/${m.total} samples over ${duration.toFixed(1)}s. Review only.`,
        );
    } else if (this.multi) {
      this.multi.total++;
      if (this.multi.total - this.multi.hits > 1) this.multi = null;
    }
    const delta = s.faces === 1 ? s.delta : null;
    const deviation =
      !!delta &&
      (Math.abs(delta.yaw) > v.yaw ||
        Math.abs(delta.pitch) > v.pitch ||
        Math.abs(delta.roll) > v.roll);
    sustain(
      "POSE",
      p.face.enabled && deviation,
      p.face.sustainedSeconds,
      delta
        ? `Baseline change in degrees (yaw, pitch, roll) ${[delta.yaw, delta.pitch, delta.roll].map(Math.round).join(", ")}`
        : "",
    );
    sustain(
      "GAZE",
      p.gaze.enabled && !deviation && Math.abs(delta?.iris ?? 0) > v.iris,
      p.gaze.sustainedSeconds,
      "Horizontal iris shift " +
        Math.round(Math.abs(delta?.iris ?? 0) * 100) +
        "% of eye width",
    );
    if (!p.phone.enabled) return alerts;
    const isMediaPipe = d?.context === "mediapipe";
    if (
      d &&
      !isMediaPipe &&
      this.previous &&
      iou(d, this.previous) < v.overlap &&
      distance(d, this.previous) > v.maxDrift
    ) {
      this.history = [];
      this.first = null;
    }
    if (d) {
      this.previous = d;
      this.first ??= now;
    }
    this.history.push(d);
    this.history = this.history.slice(-v.window);
    const hits = this.history.filter((x): x is Detection => !!x);
    if (!hits.length) {
      this.first = null;
      this.previous = null;
    }
    const minHits = isMediaPipe ? 2 : v.hits;
    const minDurationMs = isMediaPipe
      ? Math.min(p.phone.sustainedSeconds * 1000, 1300)
      : p.phone.sustainedSeconds * 1000;
    if (
      !d ||
      hits.length < minHits ||
      this.first === null ||
      now - this.first < minDurationMs
    )
      return alerts;
    const mean = hits.reduce((a, b) => a + b.score, 0) / hits.length;
    const score = isMediaPipe
      ? Math.min(1, mean * 0.8 + (hits.length / this.history.length) * 0.2)
      : Math.min(
          1,
          mean * v.detectorWeight +
            (hits.length / v.window) * v.timeWeight +
            (d.context === "desk zone" || d.context === "near keyboard"
              ? 0.5
              : 1) *
              v.contextWeight,
        );
    if (score >= p.phone.lowThreshold) {
      const high =
        score >= p.phone.highThreshold && d.context !== "near keyboard";
      emit(
        high ? "PHONE_HIGH" : "PHONE_POSSIBLE",
        Number(score.toFixed(3)),
        (high
          ? "Phone detected, high confidence"
          : "Possible phone, needs review") +
          (isMediaPipe
            ? `. MediaPipe mean ${mean.toFixed(2)}, ${hits.length}/${this.history.length} frames over ${((now - this.first) / 1000).toFixed(1)}s.`
            : `. YOLO mean ${mean.toFixed(2)}, ${hits.length}/${this.history.length} stable frames, ${d.context}, ${((now - this.first) / 1000).toFixed(1)}s. Geometry, brightness and edge checks passed.`),
      );
    }
    return alerts;
  }
}
