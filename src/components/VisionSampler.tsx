"use client";
import { useEffect, useState, type RefObject } from "react";
import {
  baseline,
  calibration,
  frame,
  landmarks,
} from "@/lib/proctoring/landmarks";
import { vision, type Pose, type Sample } from "@/config/vision";
import type { ProctoringConfig } from "@/config/proctoring";

export function VisionSampler({
  config,
  video,
  sessionId,
  token,
  onAlert,
}: {
  config: ProctoringConfig;
  video: RefObject<HTMLVideoElement | null>;
  sessionId: string;
  token: string;
  onAlert: (text: string) => void;
}) {
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState("");
  const [health, setHealth] = useState("Starting camera analysis…");
  useEffect(() => {
    if (
      !config.cameraRequired ||
      !(config.gaze.enabled || config.face.enabled || config.phone.enabled)
    )
      return;
    let stopped = false,
      timer = 0,
      gaze = config.gaze.enabled;
    const controller = new AbortController();
    let lastTime = -1,
      lastFrame = performance.now();
    let base = calibration.get(sessionId);
    const initial: Pose[] = [];
    async function sample() {
      const start = performance.now();
      let delay = vision.interval;
      try {
        const el = video.current;
        if (document.hidden) return;
        if (
          !el ||
          el.readyState < 2 ||
          el.paused ||
          lastTime === el.currentTime
        ) {
          if (el?.paused && el.srcObject) void el.play().catch(() => {});
          if (start - lastFrame > vision.stallMs)
            setHealth("Waiting for webcam frames. Check camera permissions.");
          return;
        }
        const stream = el.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks()[0];
        if (!track || track.muted || track.readyState !== "live") {
          setHealth("Camera unavailable. Reconnect to resume monitoring.");
          return;
        }
        lastFrame = start;
        lastTime = el.currentTime;
        const c = frame(el);
        const snapshot = c.toDataURL("image/jpeg", 0.78);
        let input: Sample = { faces: null, face: null, hands: [], delta: null };
        let warning = "";
        try {
          const { sample, pose } = await landmarks(c, config.phone.enabled);
          input = sample;
          if (!base && pose) {
            initial.push(pose);
            if (initial.length >= vision.calibrationFrames) {
              base = baseline(initial);
              calibration.set(sessionId, base);
            }
          } else if (!pose) initial.length = 0;
          if (!base && (gaze || config.face.enabled))
            warning = "Look straight at the camera to calibrate.";
          if (base && pose && (gaze || config.face.enabled))
            input.delta = {
              yaw: pose.yaw - base.yaw,
              pitch: pose.pitch - base.pitch,
              roll: pose.roll - base.roll,
              iris:
                gaze && pose.iris !== null && base.iris !== null
                  ? pose.iris - base.iris
                  : null,
            };
        } catch {
          warning = "Face tracking unavailable. Continue the exam.";
        }
        if (stopped || document.hidden) return;
        const result = await fetch(`/api/exam-attempts/${sessionId}/vision`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "x-session-token": token,
          },
          body: JSON.stringify({ ...input, snapshot }),
        });
        if (!result.ok) throw Error();
        const status = await result.json();
        if (status.gazeDisabled) gaze = false;
        if (status.unavailable) warning += " Phone checks unavailable.";
        if (!stopped) {
          setNotice(warning);
          setHealth(
            status.faceState
              ? `Face checks ${status.faceState} · Phone checks ${status.phoneState}`
              : "Checks disabled",
          );
          if (status.saved?.length) {
            const labels: Record<string, string> = {
              NO_FACE: "Face not visible",
              MULTIPLE_FACES: "Multiple faces visible",
              GAZE: "Sustained gaze deviation",
              POSE: "Sustained head movement",
              PHONE_POSSIBLE: "Possible phone detected",
              PHONE_HIGH: "Phone detected with high confidence",
            };
            onAlert(
              status.saved
                .map((kind: string) => labels[kind] ?? kind)
                .join(". ") +
                ". Saved for human review. This does not change your grade.",
            );
            setSaved(
              "Saved for human review · " +
                status.saved.join(", ").replaceAll("_", " ").toLowerCase(),
            );
          }
        }
      } catch {
        delay = vision.maxGap;
        if (!stopped) setHealth("Monitoring interrupted");
        if (!stopped)
          setNotice("Camera analysis interrupted. Continue the exam.");
      } finally {
        if (!stopped && (gaze || config.face.enabled || config.phone.enabled))
          timer = window.setTimeout(
            sample,
            Math.max(vision.minGap, delay - (performance.now() - start)),
          );
      }
    }
    timer = window.setTimeout(sample, vision.interval);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [config, video, sessionId, token, onAlert]);
  if (
    !config.cameraRequired ||
    !(config.gaze.enabled || config.face.enabled || config.phone.enabled)
  )
    return null;
  return (
    <div
      role="status"
      data-testid="vision-status"
      className="text-center text-xs bg-slate-800 p-1"
    >
      {health} {notice}{" "}
      {saved && <span className="text-amber-200">{saved}</span>}
    </div>
  );
}
