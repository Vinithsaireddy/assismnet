"use client";

import { useExamFocusLock } from "./useExamFocusLock";
import { VisionSampler } from "./VisionSampler";
import { useCallback, useEffect, useState, type RefObject } from "react";
import {
  browserPolicy as policy,
  type Signal,
  type ProctoringConfig,
} from "@/config/proctoring";
import {
  getActiveScreenStream,
  requestScreenShareStream,
  stopAllProctoringStreams,
} from "@/lib/proctoring/mediaStreamStore";

function capture(video: HTMLVideoElement | null) {
  if (!video || video.readyState < 2) return;
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(video, 0, 0, 320, 240);
  return canvas.toDataURL("image/jpeg", 0.7);
}

export function ExamMonitor({
  config,
  sessionId,
  token,
  video,
  save,
  onDrop,
}: {
  config: ProctoringConfig;
  sessionId: string;
  token: string;
  video: RefObject<HTMLVideoElement | null>;
  save: () => Promise<void>;
  onDrop: (active: boolean) => void;
}) {
  const { paused, resume } = useExamFocusLock(
    sessionId,
    config.tabSwitch.enabled,
  );
  const [message, setMessage] = useState("");
  const [fullscreen, setFullscreen] = useState(
    () => !!document.fullscreenElement,
  );
  const [screenLost, setScreenLost] = useState(false);
  const notify = useCallback((text: string) => {
    setMessage((previous) =>
      previous && !previous.includes(text) ? previous + " " + text : text,
    );
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let blurTimer = 0;
    let lost = false;
    let extended = false;
    let interrupted = false;

    async function report(kind: Signal) {
      const snapshot =
        config.cameraRequired && kind !== "CAMERA_LOST"
          ? capture(video.current)
          : undefined;
      if (kind === "HIDDEN" && config.tabSwitch.autoSubmit) await save();
      try {
        const res = await fetch(`/api/exam-attempts/${sessionId}/events`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-session-token": token,
          },
          body: JSON.stringify({ kind, snapshot }),
          keepalive: true,
        });
        if (!res.ok) throw Error();
        const { count, accepted, submitted } = await res.json();
        if (submitted) {
          try {
            localStorage.removeItem("proctor_exam_answers_" + sessionId);
          } catch {
            /* storage unavailable */
          }
          stopAllProctoringStreams();
          location.replace(`/candidate/result/${sessionId}?status=SUBMITTED`);
        } else if (accepted) {
          const countText = config.tabSwitch.enabled
            ? ` Hidden page count ${count} of ${config.tabSwitch.maxViolations}.`
            : "";
          notify(
            policy.signals[kind][2] +
              "." +
              countText +
              " Recorded for human review.",
          );
        }
      } catch {
        setMessage(
          "Monitoring interrupted. Check your connection and continue the exam.",
        );
      }
    }
    if (config.tabSwitch.enabled) {
      document.addEventListener(
        "visibilitychange",
        () => {
          clearTimeout(blurTimer);
          if (document.hidden) {
            void report("HIDDEN");
          }
        },
        options,
      );
      window.addEventListener(
        "blur",
        () => {
          clearTimeout(blurTimer);
          blurTimer = window.setTimeout(() => {
            if (!document.hidden && !document.hasFocus()) void report("BLUR");
          }, policy.blurMs);
        },
        options,
      );
      window.addEventListener("focus", () => clearTimeout(blurTimer), options);
    }
    document.addEventListener(
      "fullscreenchange",
      () => {
        setFullscreen(!!document.fullscreenElement);
        if (config.fullscreenRequired && !document.fullscreenElement)
          void report("FULLSCREEN_EXIT");
      },
      options,
    );
    setFullscreen(!!document.fullscreenElement);
    document.addEventListener("copy", () => void report("COPY"), options);
    document.addEventListener(
      "paste",
      (e) => {
        if (config.clipboard.blockExternalPaste) e.preventDefault();
        void report("PASTE");
      },
      options,
    );
    document.addEventListener(
      "contextmenu",
      (e) => {
        if (config.clipboard.blockRightClick) e.preventDefault();
        void report("CONTEXT_MENU");
      },
      options,
    );
    const poll = setInterval(() => {
      const current = !!(screen as Screen & { isExtended?: boolean })
        .isExtended;
      if (config.tabSwitch.enabled && current && !extended)
        void report("MULTIPLE_DISPLAYS");
      extended = current;
      if (config.screenShareRequired) {
        const missing = !getActiveScreenStream();
        if (missing && !interrupted) void report("SCREEN_LOST");
        interrupted = missing;
        setScreenLost(missing);
      }
      if (config.cameraRequired) {
        const track = (
          video.current?.srcObject as MediaStream | null
        )?.getVideoTracks()[0];
        const unavailable =
          !track || track.readyState === "ended" || track.muted;
        if (unavailable && !lost) void report("CAMERA_LOST");
        if (lost !== unavailable) onDrop(!unavailable);
        lost = unavailable;
      }
    }, policy.mergeMs);
    return () => {
      controller.abort();
      clearTimeout(blurTimer);
      clearInterval(poll);
    };
  }, [config, sessionId, token, video, save, onDrop, notify]);

  return (
    <>
      {screenLost && (
        <button
          className="bg-amber-800 p-2 text-sm"
          onClick={async () => {
            try {
              await requestScreenShareStream();
              setScreenLost(false);
            } catch (err) {
              notify(
                err instanceof Error && err.message
                  ? err.message
                  : "Unable to resume screen sharing. Select your entire screen to continue.",
              );
            }
          }}
        >
          Resume screen sharing
        </button>
      )}
      <VisionSampler
        onAlert={notify}
        config={config}
        video={video}
        sessionId={sessionId}
        token={token}
      />
      {paused || (config.fullscreenRequired && !fullscreen) ? (
        <dialog
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onCancel={(e) => e.preventDefault()}
          className="bg-slate-900 text-white rounded-xl p-6 backdrop:bg-slate-950 max-w-sm"
        >
          <h2 className="font-bold">Exam locked</h2>
          <p className="my-4">
            Return to the exam window to continue. The timer is still running.
          </p>
          <p role="status" data-testid="lock-notice">
            {message}
          </p>
          <button
            className="bg-indigo-600 p-3 rounded mt-4"
            onClick={async () => {
              if (document.hidden || !document.hasFocus()) return;
              try {
                if (config.fullscreenRequired && !document.fullscreenElement)
                  await document.documentElement.requestFullscreen();
                setMessage("");
                resume();
              } catch {
                setMessage(
                  "Fullscreen unavailable. Contact the recruiter for assistance.",
                );
              }
            }}
          >
            {config.fullscreenRequired ? "Resume in fullscreen" : "Resume exam"}
          </button>
        </dialog>
      ) : (
        message && (
          <dialog
            ref={(node) => {
              if (node && !node.open) node.showModal();
            }}
            onCancel={() => setMessage("")}
            className="rounded-xl bg-slate-900 text-white p-6 max-w-md"
          >
            <h2 data-testid="anomaly-popup" className="font-bold">
              Monitoring notice
            </h2>
            <p className="my-4">{message}</p>
            <button
              className="bg-indigo-600 px-4 py-2 rounded"
              onClick={() => setMessage("")}
            >
              Continue exam
            </button>
          </dialog>
        )
      )}
    </>
  );
}
