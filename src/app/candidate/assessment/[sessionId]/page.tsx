"use client";

import { useExamFocusLock } from "@/components/useExamFocusLock";

import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Send,
  Loader2,
  AlertTriangle,
  WifiOff,
  CheckCircle2,
  Lock,
  RefreshCw,
  Camera,
  Monitor,
  ShieldAlert,
  X,
  Video,
} from "lucide-react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { CountdownTimer } from "@/components/timer/CountdownTimer";
import { ProblemPanel } from "@/components/candidate/ProblemPanel";
import { ASSESSMENT_PROBLEM, type CodingProblem } from "@/lib/problem";
import {
  TelemetryQueueManager,
  buildClipboardPastePayload,
  buildSyntheticSnapshotPayload,
  createStableEventId,
} from "@/lib/telemetry/queue";
import {
  loadSessionCredentials,
  loadLocalDraft,
  saveLocalDraft,
  savePendingSubmissionRecovery,
  loadPendingSubmissionRecovery,
  clearPendingSubmissionRecovery,
  loadTabSwitchStrikes,
  saveTabSwitchStrikes,
} from "@/lib/telemetry/storage";
import {
  getActiveCameraStream,
  getActiveScreenStream,
  requestCameraStream,
  requestScreenShareStream,
  stopAllProctoringStreams,
} from "@/lib/proctoring/mediaStreamStore";
import {
  evaluateTabSwitchStrike,
  MAX_TAB_SWITCH_WARNINGS,
  type PasteGuardDecision,
} from "@/lib/proctoring/pasteAndTabGuard";
import {
  analyzeRgbaFramePixels,
  captureSnapshotFromVideoOrFallback,
  isCameraObstructedMetrics,
  PROLONGED_TAB_AWAY_THRESHOLD_MS,
  recordShortScreenClip,
  uploadEvidenceArtifact,
} from "@/lib/proctoring/evidenceMonitor";
import type {
  IntegrityEventType,
  SessionStatus,
  SupportedLanguage,
  ViolationType,
} from "@/types/assessment";

interface SessionStatePayload {
  sessionId: string;
  candidateName: string;
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  serverNow: string;
  language: SupportedLanguage;
  submittedCode: string;
  problem: CodingProblem;
}

interface CustomVisionEventDetail {
  type:
    | "PHONE_DETECTED"
    | "FACE_MISSING"
    | "MULTIPLE_FACES"
    | "CAMERA_OBSTRUCTED";
  confidence?: number;
  faceCount?: number;
}

export default function CandidateAssessmentWorkspacePage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const sessionId = params.sessionId;

  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<SessionStatePayload | null>(
    null
  );

  const [language, setLanguage] = useState<SupportedLanguage>("python");
  const [code, setCode] = useState<string>(
    ASSESSMENT_PROBLEM.starterCode.python
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWorkspaceLocked, setIsWorkspaceLocked] = useState(false);
  const [expirationNotice, setExpirationNotice] = useState<string | null>(null);
  const [submissionRecoveryError, setSubmissionRecoveryError] = useState<
    string | null
  >(null);

  // Live Camera & Screen Share state during exam
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [screenActive, setScreenActive] = useState<boolean>(false);
  const [mediaPromptError, setMediaPromptError] = useState<string | null>(null);
  const liveCameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveScreenVideoRef = useRef<HTMLVideoElement | null>(null);

  // Strict Proctoring Warnings, Vision Alerts & Evidence Counters
  const { paused, resume } = useExamFocusLock(
    sessionId, sessionState?.status === "IN_PROGRESS" && !isWorkspaceLocked
  );
  const [tabStrikes, setTabStrikes] = useState<number>(0);
  const [tabWarningBanner, setTabWarningBanner] = useState<string | null>(null);
  const [pasteWarningBanner, setPasteWarningBanner] = useState<string | null>(
    null
  );
  const [visionWarningBanner, setVisionWarningBanner] = useState<string | null>(
    null
  );
  const [capturedEvidenceCount, setCapturedEvidenceCount] = useState<number>(0);
  const [isRecordingScreenEvidence, setIsRecordingScreenEvidence] =
    useState<boolean>(false);
  const [showBackBlockedModal, setShowBackBlockedModal] =
    useState<boolean>(false);

  // Monitoring & telemetry queue indicators
  const [pendingTelemetryCount, setPendingTelemetryCount] = useState(0);
  const [telemetrySyncError, setTelemetrySyncError] = useState<string | null>(
    null
  );
  const [heartbeatCount, setHeartbeatCount] = useState(0);

  const sessionTokenRef = useRef<string>("");
  const candidateNameRef = useRef<string>("Candidate");
  const telemetryQueueRef = useRef<TelemetryQueueManager | null>(null);
  const submitInFlightRef = useRef<boolean>(false);
  const latestCodeRef = useRef<string>(code);
  const latestLangRef = useRef<SupportedLanguage>(language);
  const tabStrikesRef = useRef<number>(0);
  const lastVisionCaptureByTypeRef = useRef<Record<string, number>>({});

  useEffect(() => {
    latestCodeRef.current = code;
  }, [code]);

  useEffect(() => {
    latestLangRef.current = language;
  }, [language]);

  // Attach live camera & hidden screen video streams so snapshots can grab real pixels from either feed
  const syncLiveMediaStreams = useCallback(() => {
    const camStream = getActiveCameraStream();
    const scrStream = getActiveScreenStream();
    const isCamLive = Boolean(camStream);
    const isScrLive = Boolean(scrStream);

    setCameraActive(isCamLive);
    setScreenActive(isScrLive);

    if (camStream && liveCameraVideoRef.current) {
      if (liveCameraVideoRef.current.srcObject !== camStream) {
        liveCameraVideoRef.current.srcObject = camStream;
      }
      const track = camStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => setCameraActive(false);
      }
    }

    if (scrStream) {
      if (
        liveScreenVideoRef.current &&
        liveScreenVideoRef.current.srcObject !== scrStream
      ) {
        liveScreenVideoRef.current.srcObject = scrStream;
      }
      const track = scrStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => setScreenActive(false);
      }
    }
  }, []);

  // Helper to capture a timestamped snapshot and upload both the EvidenceRecord + TelemetryEvent
  const captureAndUploadViolationSnapshot = useCallback(
    async (opts: {
      violationType: ViolationType;
      telemetryEventType?: IntegrityEventType;
      sourceFeed: "CAMERA" | "SCREEN";
      bannerMessage?: string;
      extraOverlayLines?: string[];
      metadata?: Record<string, unknown>;
      cooldownMs?: number;
    }) => {
      const nowMs = Date.now();
      const cooldown = opts.cooldownMs ?? 8000;
      const lastCaptured =
        lastVisionCaptureByTypeRef.current[opts.violationType] ?? 0;
      if (nowMs - lastCaptured < cooldown) {
        return;
      }
      lastVisionCaptureByTypeRef.current[opts.violationType] = nowMs;

      if (opts.bannerMessage) {
        setVisionWarningBanner(opts.bannerMessage);
      }

      const sourceVideo =
        opts.sourceFeed === "SCREEN" && liveScreenVideoRef.current
          ? liveScreenVideoRef.current
          : liveCameraVideoRef.current;

      const snapshotDataUrl = captureSnapshotFromVideoOrFallback({
        videoElement: sourceVideo,
        violationLabel: opts.violationType,
        candidateName: candidateNameRef.current,
        sessionId,
        extraOverlayLines: opts.extraOverlayLines,
      });

      if (opts.telemetryEventType) {
        telemetryQueueRef.current?.enqueue({
          id: createStableEventId("viol"),
          eventType: opts.telemetryEventType,
          clientTimestamp: new Date(nowMs).toISOString(),
          metadata: {
            violationType: opts.violationType,
            evidenceAttached: Boolean(snapshotDataUrl),
            ...(opts.metadata ?? {}),
          },
        });
      }

      if (snapshotDataUrl) {
        const uploadedId = await uploadEvidenceArtifact({
          sessionId,
          sessionToken: sessionTokenRef.current,
          violationType: opts.violationType,
          mediaType: "SNAPSHOT",
          mimeType: "image/jpeg",
          base64Data: snapshotDataUrl,
          metadata: {
            sourceFeed: opts.sourceFeed,
            ...(opts.metadata ?? {}),
          },
        });
        if (uploadedId) {
          setCapturedEvidenceCount((c) => c + 1);
        }
      }
    },
    [sessionId]
  );

  // Core idempotent submission handler
  const executeSubmission = useCallback(
    async (source: "MANUAL" | "AUTO_EXPIRATION" | "AUTO_VIOLATION") => {
      if (submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      setIsSubmitting(true);
      setSubmissionRecoveryError(null);
      setShowBackBlockedModal(false);

      if (source === "AUTO_EXPIRATION") {
        setIsWorkspaceLocked(true);
        setExpirationNotice(
          "Time has expired (00:00). Your editor is locked and your latest code is being submitted automatically..."
        );
      } else if (source === "AUTO_VIOLATION") {
        setIsWorkspaceLocked(true);
        setExpirationNotice(
          `Maximum tab-switch warnings (${MAX_TAB_SWITCH_WARNINGS}/${MAX_TAB_SWITCH_WARNINGS}) exceeded. Workspace locked and auto-submitting your exam...`
        );
      }

      const payloadCode = latestCodeRef.current;
      const payloadLang = latestLangRef.current;

      try {
        await telemetryQueueRef.current?.flush().catch(() => undefined);

        const res = await fetch("/api/sessions/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            sessionToken: sessionTokenRef.current,
            submittedCode: payloadCode,
            language: payloadLang,
            submissionSource: source,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (res.ok) {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          stopAllProctoringStreams();
          router.replace(
            `/candidate/result/${sessionId}?status=${encodeURIComponent(
              data.status ||
                (source === "AUTO_EXPIRATION" ? "EXPIRED" : "SUBMITTED")
            )}`
          );
          return;
        }

        if (res.status === 409) {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          stopAllProctoringStreams();
          const existingStatus = data?.error?.details?.status || "SUBMITTED";
          router.replace(
            `/candidate/result/${sessionId}?status=${encodeURIComponent(
              existingStatus
            )}`
          );
          return;
        }

        if (res.status === 410) {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          stopAllProctoringStreams();
          setExpirationNotice(
            "This assessment session has expired on the server and is now closed."
          );
          router.replace(`/candidate/result/${sessionId}?status=EXPIRED`);
          return;
        }

        throw new Error(
          data?.error?.message || `Submission failed (HTTP ${res.status})`
        );
      } catch (err) {
        savePendingSubmissionRecovery({
          sessionId,
          submittedCode: payloadCode,
          language: payloadLang,
          submissionSource: source,
          failedAt: new Date().toISOString(),
        });
        setSubmissionRecoveryError(
          err instanceof Error
            ? `Submission could not be confirmed (${err.message}). A local recovery copy of your code has been preserved—click Retry Submission or reconnect to the network.`
            : "Network connection dropped during submission. Your code is safely cached locally for retry."
        );
      } finally {
        submitInFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [router, sessionId]
  );

  // 1. Load authoritative session state
  useEffect(() => {
    let cancelled = false;

    async function initWorkspace() {
      const creds = loadSessionCredentials(sessionId);
      if (!creds?.sessionToken) {
        setAuthError(
          "Missing session authorization token. Please start a new assessment from onboarding."
        );
        setIsLoading(false);
        return;
      }

      sessionTokenRef.current = creds.sessionToken;
      const savedStrikes = loadTabSwitchStrikes(sessionId);
      tabStrikesRef.current = savedStrikes;
      setTabStrikes(savedStrikes);

      try {
        const res = await fetch(`/api/sessions/${sessionId}`, {
          headers: {
            "x-session-token": creds.sessionToken,
          },
        });

        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setAuthError(
              data?.error?.message ||
                "Unable to load assessment session. Verify your session link."
            );
            setIsLoading(false);
          }
          return;
        }

        if (cancelled) return;
        const loaded = data as SessionStatePayload;
        candidateNameRef.current = loaded.candidateName;
        setSessionState(loaded);

        if (loaded.status !== "IN_PROGRESS") {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          stopAllProctoringStreams();
          router.replace(
            `/candidate/result/${sessionId}?status=${loaded.status}`
          );
          return;
        }

        const initialLang = loaded.language || "python";
        const cachedDraft = loadLocalDraft(sessionId, initialLang);
        const initialCode =
          cachedDraft ??
          loaded.submittedCode ??
          ASSESSMENT_PROBLEM.starterCode[initialLang];

        setLanguage(initialLang);
        setCode(initialCode);
        setIsLoading(false);

        if (!getActiveCameraStream()) {
          requestCameraStream()
            .then(() => {
              if (!cancelled) syncLiveMediaStreams();
            })
            .catch(() => {
              if (!cancelled) syncLiveMediaStreams();
            });
        } else {
          syncLiveMediaStreams();
        }

        const pendingRecovery = loadPendingSubmissionRecovery(sessionId);
        if (pendingRecovery) {
          setCode(pendingRecovery.submittedCode);
          setLanguage(pendingRecovery.language);
          setSubmissionRecoveryError(
            "An earlier submission attempt was interrupted before server confirmation. Click Retry Submission to finalize."
          );
        }
      } catch {
        if (!cancelled) {
          setAuthError(
            "Network error connecting to assessment server. Please refresh once connected."
          );
          setIsLoading(false);
        }
      }
    }

    void initWorkspace();
    return () => {
      cancelled = true;
    };
  }, [router, sessionId, syncLiveMediaStreams]);

  useEffect(() => {
    if (!isLoading && sessionState) {
      syncLiveMediaStreams();
    }
  }, [isLoading, sessionState, cameraActive, screenActive, syncLiveMediaStreams]);

  // 2. Lock Browser Back Navigation while exam is IN_PROGRESS
  useEffect(() => {
    if (
      !sessionState ||
      sessionState.status !== "IN_PROGRESS" ||
      isWorkspaceLocked
    ) {
      return;
    }

    window.history.pushState(
      { proctorExamLocked: true },
      "",
      window.location.href
    );

    const handlePopState = () => {
      window.history.pushState(
        { proctorExamLocked: true },
        "",
        window.location.href
      );
      setShowBackBlockedModal(true);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isWorkspaceLocked, sessionState]);

  // 3. Multi-Tab Detection (BroadcastChannel) + Tab-Switching Duration (>5s Screen Recording + Return Snapshot) + 3-Strike Rule
  useEffect(() => {
    if (
      !sessionState ||
      sessionState.status !== "IN_PROGRESS" ||
      isWorkspaceLocked
    ) {
      return;
    }

    const queue = new TelemetryQueueManager({
      sessionId,
      sessionToken: sessionTokenRef.current,
      onQueueStatusChange: ({ pendingCount, lastSyncError }) => {
        setPendingTelemetryCount(pendingCount);
        setTelemetrySyncError(lastSyncError);
      },
    });

    telemetryQueueRef.current = queue;
    queue.start();

    // BroadcastChannel detects if candidate opens another tab of the application concurrently
    let tabChannel: BroadcastChannel | null = null;
    const tabInstanceId = createStableEventId("tab");
    try {
      if (typeof BroadcastChannel !== "undefined") {
        tabChannel = new BroadcastChannel(`proctor_tab_guard_${sessionId}`);
        tabChannel.postMessage({
          type: "EXAM_TAB_OPENED",
          tabInstanceId,
          timestamp: Date.now(),
        });
        tabChannel.onmessage = (msg) => {
          if (
            msg?.data?.type === "EXAM_TAB_OPENED" &&
            msg.data.tabInstanceId !== tabInstanceId
          ) {
            void captureAndUploadViolationSnapshot({
              violationType: "MULTIPLE_TAB_SWITCH",
              telemetryEventType: "multiple_tabs_detected",
              sourceFeed: "SCREEN",
              bannerMessage:
                "Multiple Examination Tabs Detected! Concurrent tabs are logged and snapshot evidence has been attached.",
              extraOverlayLines: [
                "Event: Concurrent duplicate exam tab detected via BroadcastChannel",
                `Active URL: ${window.location.pathname}`,
              ],
              metadata: {
                detectionMechanism: "BroadcastChannel",
                visibilityState: document.visibilityState,
              },
              cooldownMs: 3000,
            });
          }
        };
      }
    } catch {
      tabChannel = null;
    }

    // Track tab-away duration (> 5 seconds triggers screen recording + return snapshot!)
    let blurStartedAtMs: number | null = null;
    let prolongedAwayExceeded = false;
    let fiveSecAwayTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerFiveSecondAwayRecording = async (blurTimestampMs: number) => {
      prolongedAwayExceeded = true;
      const awaySoFarSec = Math.round((Date.now() - blurTimestampMs) / 1000);

      queue.enqueue({
        id: createStableEventId("away5s"),
        eventType: "prolonged_tab_away",
        clientTimestamp: new Date().toISOString(),
        metadata: {
          thresholdSeconds: 5,
          awayDurationSeconds: Math.max(5, awaySoFarSec),
          recordingTriggered: true,
        },
      });

      const activeStream = getActiveScreenStream() ?? getActiveCameraStream();
      if (!activeStream) return;

      setIsRecordingScreenEvidence(true);
      try {
        const clip = await recordShortScreenClip(activeStream, 3500);
        if (clip) {
          const uploadedId = await uploadEvidenceArtifact({
            sessionId,
            sessionToken: sessionTokenRef.current,
            violationType: "PROLONGED_TAB_SWITCH_RECORDING",
            mediaType: "SCREEN_RECORDING",
            mimeType: clip.mimeType,
            base64Data: clip.base64Data,
            durationMs: clip.durationMs,
            metadata: {
              reason: "Candidate away from examination tab > 5 seconds",
              thresholdSeconds: 5,
              streamSource: getActiveScreenStream() ? "SCREEN_SHARE" : "CAMERA",
            },
          });
          if (uploadedId) {
            setCapturedEvidenceCount((c) => c + 1);
          }
        }
      } finally {
        setIsRecordingScreenEvidence(false);
      }
    };

    const handleBlurTransition = (source: string) => {
      const recorded = queue.recordFocusChange("integrity_blur", source);
      if (!recorded) return;

      const nowMs = Date.now();
      blurStartedAtMs = nowMs;
      prolongedAwayExceeded = false;

      // Capture immediate browser/screen evidence snapshot for Multiple Tab / Tab Switch Detection
      void captureAndUploadViolationSnapshot({
        violationType: "MULTIPLE_TAB_SWITCH",
        sourceFeed: "SCREEN",
        extraOverlayLines: [
          `Trigger: ${source} | Visibility: ${document.visibilityState}`,
          `Viewport: ${window.innerWidth}x${window.innerHeight}`,
        ],
        metadata: {
          triggerSource: source,
          visibilityState: document.visibilityState,
          windowFocused: document.hasFocus(),
        },
        cooldownMs: 1000,
      });

      // Start 5-second prolonged tab-away timer
      if (fiveSecAwayTimer) clearTimeout(fiveSecAwayTimer);
      fiveSecAwayTimer = setTimeout(() => {
        void triggerFiveSecondAwayRecording(nowMs);
      }, PROLONGED_TAB_AWAY_THRESHOLD_MS);

      const nextCount = tabStrikesRef.current + 1;
      tabStrikesRef.current = nextCount;
      setTabStrikes(nextCount);
      saveTabSwitchStrikes(sessionId, nextCount);

      const strikeDecision = evaluateTabSwitchStrike(
        nextCount,
        MAX_TAB_SWITCH_WARNINGS
      );
      setTabWarningBanner(strikeDecision.warningMessage);

      if (strikeDecision.shouldAutoSubmit) {
        if (fiveSecAwayTimer) {
          clearTimeout(fiveSecAwayTimer);
          fiveSecAwayTimer = null;
        }
        void executeSubmission("AUTO_VIOLATION");
      }
    };

    const handleFocusRegained = (source: string) => {
      const recorded = queue.recordFocusChange("integrity_focus", source);
      if (fiveSecAwayTimer) {
        clearTimeout(fiveSecAwayTimer);
        fiveSecAwayTimer = null;
      }

      if (recorded && blurStartedAtMs !== null) {
        const awayMs = Date.now() - blurStartedAtMs;
        // If candidate did not return within 5 seconds, capture a snapshot when they return!
        if (prolongedAwayExceeded || awayMs >= PROLONGED_TAB_AWAY_THRESHOLD_MS) {
          const awaySec = Number((awayMs / 1000).toFixed(1));
          void captureAndUploadViolationSnapshot({
            violationType: "PROLONGED_TAB_RETURN_SNAPSHOT",
            sourceFeed: "CAMERA",
            bannerMessage: `Prolonged Tab Absence Recorded (${awaySec}s > 5s limit): Screen recording and return camera snapshot have been attached to your violation record.`,
            extraOverlayLines: [
              `Return Snapshot after ${awaySec}s away (> 5.0s threshold)`,
              `Return Trigger: ${source}`,
            ],
            metadata: {
              awayDurationMs: awayMs,
              awayDurationSeconds: awaySec,
              returnTrigger: source,
            },
            cooldownMs: 500,
          });
        }
        blurStartedAtMs = null;
        prolongedAwayExceeded = false;
      }
    };

    const handleWindowBlur = () => handleBlurTransition("window.blur");
    const handleWindowFocus = () => handleFocusRegained("window.focus");

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        handleBlurTransition("document.visibilitychange");
      } else if (document.visibilityState === "visible") {
        handleFocusRegained("document.visibilitychange");
      }
    };

    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Periodic 30-second visual heartbeat
    let seq = 0;
    const emitHeartbeat = () => {
      seq += 1;
      setHeartbeatCount(seq);
      const snap = buildSyntheticSnapshotPayload(seq, latestLangRef.current, {
        cameraLive: Boolean(getActiveCameraStream()),
        screenLive: Boolean(getActiveScreenStream()),
      });
      queue.enqueue(snap);
    };

    const initialHeartbeatTimeout = setTimeout(emitHeartbeat, 2000);
    const heartbeatInterval = setInterval(emitHeartbeat, 30_000);

    const handleOnlineRecovery = () => {
      const pending = loadPendingSubmissionRecovery(sessionId);
      if (pending && !submitInFlightRef.current) {
        void executeSubmission(pending.submissionSource);
      }
    };
    window.addEventListener("online", handleOnlineRecovery);

    return () => {
      if (fiveSecAwayTimer) clearTimeout(fiveSecAwayTimer);
      if (tabChannel) tabChannel.close();
      clearTimeout(initialHeartbeatTimeout);
      clearInterval(heartbeatInterval);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnlineRecovery);
      void queue.flush();
      queue.stop();
    };
  }, [
    captureAndUploadViolationSnapshot,
    executeSubmission,
    isWorkspaceLocked,
    sessionId,
    sessionState,
  ]);

  // 4. Automated Camera Vision Monitor: Phone Detection, Face Disappearance, Multiple Faces, and Camera Obstruction
  useEffect(() => {
    if (
      !sessionState ||
      sessionState.status !== "IN_PROGRESS" ||
      isWorkspaceLocked
    ) {
      return;
    }

    // Optional Chromium native FaceDetector support when available
    let nativeFaceDetector: {
      detect: (source: HTMLCanvasElement) => Promise<Array<unknown>>;
    } | null = null;
    try {
      const FaceDetectorCtor = (
        window as unknown as {
          FaceDetector?: new (opts?: {
            fastMode?: boolean;
            maxDetectedFaces?: number;
          }) => { detect: (source: HTMLCanvasElement) => Promise<Array<unknown>> };
        }
      ).FaceDetector;
      if (typeof FaceDetectorCtor === "function") {
        nativeFaceDetector = new FaceDetectorCtor({
          fastMode: true,
          maxDetectedFaces: 4,
        });
      }
    } catch {
      nativeFaceDetector = null;
    }

    // Optional TensorFlow COCO-SSD object detector if dynamically loaded on window (zero hard crash if offline)
    const getOptionalObjectDetector = () =>
      (
        window as unknown as {
          __proctorObjectDetector?: {
            detect: (
              video: HTMLVideoElement | HTMLCanvasElement
            ) => Promise<Array<{ class: string; score: number }>>;
          };
        }
      ).__proctorObjectDetector ?? null;

    let consecutiveMissingFaceTicks = 0;
    const analysisCanvas = document.createElement("canvas");
    analysisCanvas.width = 160;
    analysisCanvas.height = 120;

    const inspectCameraFrame = async () => {
      const video = liveCameraVideoRef.current;
      if (
        !video ||
        !getActiveCameraStream() ||
        video.readyState < 2 ||
        video.videoWidth === 0
      ) {
        return;
      }

      const ctx = analysisCanvas.getContext("2d", {
        willReadFrequently: true,
      });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, analysisCanvas.width, analysisCanvas.height);
      const imgData = ctx.getImageData(
        0,
        0,
        analysisCanvas.width,
        analysisCanvas.height
      );
      const metrics = analyzeRgbaFramePixels(
        imgData.data,
        analysisCanvas.width,
        analysisCanvas.height
      );

      // A. Camera Obstruction check (covered lens / near-black or flat solid frame)
      if (isCameraObstructedMetrics(metrics)) {
        await captureAndUploadViolationSnapshot({
          violationType: "CAMERA_OBSTRUCTED",
          telemetryEventType: "camera_obstructed",
          sourceFeed: "CAMERA",
          bannerMessage:
            "Camera Obstruction Detected! Your webcam appears covered or obstructed. Snapshot evidence has been recorded.",
          extraOverlayLines: [
            `Brightness: ${metrics.meanBrightness.toFixed(1)} | StdDev: ${metrics.luminanceStdDev.toFixed(1)}`,
          ],
          metadata: {
            meanBrightness: Number(metrics.meanBrightness.toFixed(2)),
            luminanceStdDev: Number(metrics.luminanceStdDev.toFixed(2)),
          },
          cooldownMs: 12_000,
        });
        return;
      }

      // B. Mobile Phone Detection (ML COCO-SSD if present + emissive phone screen heuristic)
      let phoneDetected = false;
      let phoneConfidence = 0.78;
      const mlDetector = getOptionalObjectDetector();
      if (mlDetector) {
        try {
          const preds = await mlDetector.detect(video);
          const phonePred = preds.find(
            (p) =>
              (p.class === "cell phone" || p.class === "mobile phone") &&
              p.score >= 0.45
          );
          if (phonePred) {
            phoneDetected = true;
            phoneConfidence = Number(phonePred.score.toFixed(2));
          }
        } catch {
          // Ignore ML inference error
        }
      } else if (metrics.phoneLikeScreenClusterDetected) {
        phoneDetected = true;
      }

      if (phoneDetected) {
        await captureAndUploadViolationSnapshot({
          violationType: "PHONE_DETECTED",
          telemetryEventType: "phone_detected",
          sourceFeed: "CAMERA",
          bannerMessage:
            "Mobile Phone Detected in Camera Feed! Unauthorized devices are prohibited; snapshot attached to violation record.",
          extraOverlayLines: [
            `Detector: Mobile Phone (${Math.round(phoneConfidence * 100)}% confidence)`,
          ],
          metadata: {
            confidence: phoneConfidence,
            detector: mlDetector ? "coco-ssd" : "emissive-bezel-heuristic",
          },
          cooldownMs: 10_000,
        });
      }

      // C. Face Presence & Multiple Faces Detection
      let detectedFaces: number | null = null;
      if (nativeFaceDetector) {
        try {
          const faces = await nativeFaceDetector.detect(analysisCanvas);
          detectedFaces = faces.length;
        } catch {
          detectedFaces = null;
        }
      }

      // Skip synthetic green fake-device test pattern unless nativeFaceDetector is active,
      // while applying skin-cluster analysis on real camera feeds
      const isSyntheticFakeChromeFeed =
        !nativeFaceDetector &&
        metrics.skinToneClusterCount === 0 &&
        metrics.luminanceStdDev > 25 &&
        metrics.meanBrightness > 60 &&
        navigator.webdriver === true;

      if (isSyntheticFakeChromeFeed) {
        return;
      }

      const effectiveFaceCount =
        detectedFaces !== null ? detectedFaces : metrics.skinToneClusterCount;

      if (effectiveFaceCount >= 2) {
        consecutiveMissingFaceTicks = 0;
        await captureAndUploadViolationSnapshot({
          violationType: "MULTIPLE_FACES",
          telemetryEventType: "multiple_faces",
          sourceFeed: "CAMERA",
          bannerMessage: `Multiple Faces Detected (${effectiveFaceCount} faces)! Only the registered candidate may be present; snapshot captured.`,
          extraOverlayLines: [`Detected Faces: ${effectiveFaceCount}`],
          metadata: {
            faceCount: effectiveFaceCount,
            detector:
              detectedFaces !== null
                ? "BrowserFaceDetector"
                : "SkinClusterHeuristic",
          },
          cooldownMs: 10_000,
        });
      } else if (effectiveFaceCount === 0) {
        consecutiveMissingFaceTicks++;
        if (consecutiveMissingFaceTicks >= 2) {
          await captureAndUploadViolationSnapshot({
            violationType: "FACE_MISSING",
            telemetryEventType: "face_missing",
            sourceFeed: "CAMERA",
            bannerMessage:
              "Candidate Face Not Visible! Please keep your face centered in the webcam frame; snapshot recorded.",
            extraOverlayLines: ["Detected Faces: 0 (Face disappeared)"],
            metadata: {
              faceCount: 0,
              detector:
                detectedFaces !== null
                  ? "BrowserFaceDetector"
                  : "SkinClusterHeuristic",
            },
            cooldownMs: 12_000,
          });
        }
      } else {
        consecutiveMissingFaceTicks = 0;
      }
    };

    const visionInterval = setInterval(() => {
      void inspectCameraFrame();
    }, 3500);

    // Deterministic event bridge (`proctor:vision-signal`) enabling QA & E2E verification
    // of Phone Detection, Face Missing, Multiple Faces, and Camera Obstruction pipelines
    const handleVisionSignal = (evt: Event) => {
      const detail = (evt as CustomEvent<CustomVisionEventDetail>).detail;
      if (!detail?.type) return;

      if (detail.type === "PHONE_DETECTED") {
        void captureAndUploadViolationSnapshot({
          violationType: "PHONE_DETECTED",
          telemetryEventType: "phone_detected",
          sourceFeed: "CAMERA",
          bannerMessage:
            "Mobile Phone Detected in Camera Feed! Unauthorized devices are prohibited; snapshot attached to violation record.",
          extraOverlayLines: [
            `Detector: Mobile Phone (${Math.round(
              (detail.confidence ?? 0.92) * 100
            )}% confidence)`,
          ],
          metadata: {
            confidence: detail.confidence ?? 0.92,
            detector: "vision-monitor",
          },
          cooldownMs: 200,
        });
      } else if (detail.type === "FACE_MISSING") {
        void captureAndUploadViolationSnapshot({
          violationType: "FACE_MISSING",
          telemetryEventType: "face_missing",
          sourceFeed: "CAMERA",
          bannerMessage:
            "Candidate Face Not Visible! Please keep your face centered in the webcam frame; snapshot recorded.",
          extraOverlayLines: ["Detected Faces: 0 (Face disappeared)"],
          metadata: { faceCount: 0, detector: "vision-monitor" },
          cooldownMs: 200,
        });
      } else if (detail.type === "MULTIPLE_FACES") {
        const count = detail.faceCount ?? 2;
        void captureAndUploadViolationSnapshot({
          violationType: "MULTIPLE_FACES",
          telemetryEventType: "multiple_faces",
          sourceFeed: "CAMERA",
          bannerMessage: `Multiple Faces Detected (${count} faces)! Only the registered candidate may be present; snapshot captured.`,
          extraOverlayLines: [`Detected Faces: ${count}`],
          metadata: { faceCount: count, detector: "vision-monitor" },
          cooldownMs: 200,
        });
      } else if (detail.type === "CAMERA_OBSTRUCTED") {
        void captureAndUploadViolationSnapshot({
          violationType: "CAMERA_OBSTRUCTED",
          telemetryEventType: "camera_obstructed",
          sourceFeed: "CAMERA",
          bannerMessage:
            "Camera Obstruction Detected! Your webcam appears covered or obstructed. Snapshot evidence has been recorded.",
          extraOverlayLines: ["Camera Lens Covered / Obstructed"],
          metadata: { meanBrightness: 3.2, detector: "vision-monitor" },
          cooldownMs: 200,
        });
      }
    };

    window.addEventListener("proctor:vision-signal", handleVisionSignal);

    return () => {
      clearInterval(visionInterval);
      window.removeEventListener("proctor:vision-signal", handleVisionSignal);
    };
  }, [
    captureAndUploadViolationSnapshot,
    isWorkspaceLocked,
    sessionState,
  ]);

  // 5. Debounced server draft sync
  useEffect(() => {
    if (!sessionState || isWorkspaceLocked) return;
    saveLocalDraft(sessionId, language, code);

    const syncTimer = setTimeout(() => {
      void fetch(`/api/sessions/${sessionId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-session-token": sessionTokenRef.current,
        },
        body: JSON.stringify({ code, language }),
      }).catch(() => undefined);
    }, 5000);

    return () => clearTimeout(syncTimer);
  }, [code, isWorkspaceLocked, language, sessionId, sessionState]);

  function handleLanguageSwitch(nextLang: SupportedLanguage) {
    if (isWorkspaceLocked || isSubmitting) return;
    saveLocalDraft(sessionId, language, code);
    const existingNextDraft = loadLocalDraft(sessionId, nextLang);
    setLanguage(nextLang);
    setCode(existingNextDraft ?? ASSESSMENT_PROBLEM.starterCode[nextLang]);
  }

  function handleEditorPasteEvaluated(decision: PasteGuardDecision) {
    if (!decision.allowed) {
      setPasteWarningBanner(
        `External Copy-Paste Blocked! Pasting code from outside the exam workspace (${decision.characterCount} chars) is strictly prohibited and has been logged. Copying and pasting within your own editor code is allowed.`
      );
    }

    const payload = buildClipboardPastePayload(
      decision.characterCount,
      "code_editor",
      {
        blocked: !decision.allowed,
        pasteSource: decision.source,
      }
    );
    telemetryQueueRef.current?.enqueue(payload);
  }

  async function handleReconnectMedia() {
    setMediaPromptError(null);
    try {
      if (!getActiveCameraStream()) {
        await requestCameraStream();
      }
      if (!getActiveScreenStream()) {
        await requestScreenShareStream();
      }
      syncLiveMediaStreams();
    } catch (err) {
      setMediaPromptError(
        err instanceof Error
          ? err.message
          : "Both Camera and Screen Share permissions must be granted to continue editing."
      );
      syncLiveMediaStreams();
    }
  }

  const handleTimerExpired = useCallback(() => {
    void executeSubmission("AUTO_EXPIRATION");
  }, [executeSubmission]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-indigo-400 animate-spin" />
        <p className="text-sm text-slate-400">
          Loading authoritative assessment workspace...
        </p>
      </div>
    );
  }

  if (authError || !sessionState) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-rose-400" />
          </div>
          <h1 className="text-lg font-semibold text-white">
            Workspace Access Denied
          </h1>
          <p
            data-testid="workspace-auth-error"
            className="text-sm text-slate-400"
          >
            {authError || "Session could not be loaded."}
          </p>
          <Link
            href="/candidate/start"
            className="inline-block px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors"
          >
            Return to Candidate Onboarding
          </Link>
        </div>
      </div>
    );
  }

  const mediaGateBlocking =
    !isWorkspaceLocked && (!cameraActive || !screenActive);

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden relative">
      {/* Hidden video sink for capturing screen-share frames during tab violations */}
      <video
        ref={liveScreenVideoRef}
        autoPlay
        playsInline
        muted
        className="hidden"
        aria-hidden="true"
      />

      {/* Top Assessment Control Bar */}
      <header className="h-14 px-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between shrink-0 gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-md bg-indigo-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
          <div className="truncate">
            <span className="font-semibold text-sm text-white mr-2">
              SentinelEval
            </span>
            <span className="text-xs text-slate-400 hidden sm:inline">
              Candidate: {sessionState.candidateName}
            </span>
          </div>

          {/* Visible Live Camera + Screen Share Monitoring Indicator */}
          <div
            data-testid="proctoring-indicator"
            className={`hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs ${
              cameraActive && screenActive
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/15 border-rose-500/40 text-rose-300"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                cameraActive && screenActive
                  ? "bg-emerald-400 animate-pulse"
                  : "bg-rose-400"
              }`}
            />
            <Camera className="w-3.5 h-3.5" />
            <span>Cam: {cameraActive ? "ON" : "OFF"}</span>
            <span>•</span>
            <Monitor className="w-3.5 h-3.5" />
            <span>Screen: {screenActive ? "ON" : "OFF"}</span>
            {heartbeatCount > 0 && (
              <span className="opacity-80 font-mono text-[11px]">
                (HB #{heartbeatCount})
              </span>
            )}
          </div>

          {/* Tab Switch Strike Counter Badge */}
          <div
            data-testid="tab-strikes-badge"
            className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium ${
              tabStrikes === 0
                ? "bg-slate-900 border-slate-700 text-slate-300"
                : tabStrikes < MAX_TAB_SWITCH_WARNINGS
                ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                : "bg-rose-500/20 border-rose-500/50 text-rose-300"
            }`}
          >
            <span>
              Tab Warnings: {Math.min(tabStrikes, MAX_TAB_SWITCH_WARNINGS)}/
              {MAX_TAB_SWITCH_WARNINGS}
            </span>
          </div>

          {isRecordingScreenEvidence && (
            <div
              data-testid="screen-recording-active-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs animate-pulse"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Recording Evidence...</span>
            </div>
          )}

          {capturedEvidenceCount > 0 && (
            <div
              data-testid="evidence-captured-badge"
              className="hidden xl:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs"
            >
              <span>Evidence Logged: {capturedEvidenceCount}</span>
            </div>
          )}

          {telemetrySyncError && (
            <div
              data-testid="telemetry-offline-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs"
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>Queue Offline ({pendingTelemetryCount} buffered)</span>
            </div>
          )}
        </div>

        {/* Right Controls: Status, Timer, Submit */}
        <div className="flex items-center gap-3 shrink-0">
          <span
            data-testid="session-status-badge"
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
              isWorkspaceLocked
                ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                : "bg-indigo-500/10 border-indigo-500/30 text-indigo-300"
            }`}
          >
            {isWorkspaceLocked ? "Locked" : "In Progress"}
          </span>

          <CountdownTimer
            expiresAtIso={sessionState.expiresAt}
            serverNowIso={sessionState.serverNow}
            isLocked={isWorkspaceLocked}
            onExpire={handleTimerExpired}
          />

          <button
            type="button"
            data-testid="submit-assessment-btn"
            disabled={isWorkspaceLocked || isSubmitting}
            onClick={() => void executeSubmission("MANUAL")}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors shadow-sm"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                Submit Exam
              </>
            )}
          </button>
        </div>
      </header>

      {/* AI Vision / Prolonged Tab Recording Alert Banner */}
      {visionWarningBanner && (
        <div
          role="alert"
          data-testid="vision-warning-banner"
          className="px-4 py-2.5 bg-rose-500/20 border-b border-rose-500/40 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{visionWarningBanner}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss vision warning"
            onClick={() => setVisionWarningBanner(null)}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {paused && (
        <dialog
          ref={(node) => { if (node && !node.open) node.showModal(); }}
          onCancel={(event) => event.preventDefault()}
          aria-labelledby="focus-lock-title"
          className="max-w-sm rounded-xl bg-slate-900 p-6 text-white backdrop:bg-slate-950"
        >
          <h2 id="focus-lock-title" className="text-lg font-semibold">Exam locked</h2>
          <p className="my-4">Return to this window and resume to continue. The exam timer is still running.</p>
          <p data-testid="tab-warning-banner" role="alert" className="text-sm text-amber-300">
            {tabWarningBanner}
          </p>
          <button type="button" className="mt-4 rounded-lg bg-indigo-600 px-4 py-2"
            onClick={() => { resume(); setTabWarningBanner(null); }}>
            Resume exam
          </button>
        </dialog>
      )}

      {/* External Copy-Paste Blocked Warning Banner */}
      {pasteWarningBanner && (
        <div
          role="alert"
          data-testid="paste-warning-banner"
          className="px-4 py-2.5 bg-rose-500/15 border-b border-rose-500/40 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{pasteWarningBanner}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss paste warning"
            onClick={() => setPasteWarningBanner(null)}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Expiration / Auto-Violation Notice */}
      {expirationNotice && (
        <div
          role="alert"
          data-testid="expiration-banner"
          className="px-4 py-2.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-200 text-xs sm:text-sm flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{expirationNotice}</span>
          </div>
        </div>
      )}

      {/* Offline Submission Recovery Banner */}
      {submissionRecoveryError && (
        <div
          role="alert"
          data-testid="submission-recovery-banner"
          className="px-4 py-2.5 bg-rose-500/15 border-b border-rose-500/40 text-rose-200 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{submissionRecoveryError}</span>
          </div>
          <button
            type="button"
            data-testid="retry-submission-btn"
            disabled={isSubmitting}
            onClick={() => {
              const pending = loadPendingSubmissionRecovery(sessionId);
              void executeSubmission(pending?.submissionSource ?? "MANUAL");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Submission
          </button>
        </div>
      )}

      {/* Two-Panel Workspace Layout */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-800 min-h-0 overflow-hidden">
          <ProblemPanel problem={sessionState.problem} />
        </div>

        <div className="lg:col-span-7 flex flex-col min-h-0 overflow-hidden bg-slate-950">
          <div className="h-12 px-4 bg-slate-900/70 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="language-select"
                className="text-xs font-medium text-slate-400"
              >
                Language:
              </label>
              <select
                id="language-select"
                data-testid="language-selector"
                value={language}
                disabled={
                  isWorkspaceLocked || isSubmitting || mediaGateBlocking
                }
                onChange={(e) =>
                  handleLanguageSwitch(e.target.value as SupportedLanguage)
                }
                className="px-3 py-1 rounded-md bg-slate-950 border border-slate-700 text-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
              >
                <option value="python">Python 3</option>
                <option value="javascript">JavaScript (Node.js)</option>
                <option value="java">Java 17</option>
              </select>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-slate-400">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                AI Vision & Screen Evidence Active
              </span>
            </div>
          </div>

          <CodeEditor
            code={code}
            language={language}
            disabled={isWorkspaceLocked || isSubmitting || mediaGateBlocking}
            onChange={setCode}
            onPasteEvaluated={handleEditorPasteEvaluated}
          />
        </div>
      </main>

      {/* Live Always-On Webcam Feed (Bottom-Right Corner PiP) */}
      <div
        data-testid="live-webcam-pip"
        className="fixed bottom-4 right-4 z-30 w-44 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl overflow-hidden"
      >
        <div className="px-2.5 py-1 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-medium text-slate-200">
            <span
              className={`w-2 h-2 rounded-full ${
                cameraActive ? "bg-emerald-400 animate-pulse" : "bg-rose-500"
              }`}
            />
            AI Guard Cam
          </span>
          <span className="text-slate-400 font-mono">
            {cameraActive ? "REC" : "OFF"}
          </span>
        </div>
        <div className="h-28 bg-slate-950 flex items-center justify-center">
          <video
            ref={liveCameraVideoRef}
            data-testid="workspace-camera-video"
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${
              cameraActive ? "block" : "hidden"
            }`}
          />
          {!cameraActive && (
            <span className="text-[11px] text-rose-400 px-2 text-center">
              Camera Disconnected
            </span>
          )}
        </div>
      </div>

      {/* Compulsory Camera & Screen-Share Re-Enable Blocking Modal */}
      {mediaGateBlocking && (
        <div
          data-testid="media-reconnect-modal"
          className="fixed inset-0 z-40 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  Camera & Screen Share Required
                </h2>
                <p className="text-xs text-slate-400">
                  Your exam timer continues on the server. Re-enable compulsory
                  proctoring feeds to unlock the code editor.
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs bg-slate-950 p-3.5 rounded-lg border border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Live Webcam Feed</span>
                <span
                  className={
                    cameraActive
                      ? "text-emerald-400 font-medium"
                      : "text-rose-400 font-medium"
                  }
                >
                  {cameraActive ? "Connected" : "Required"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Screen Share Stream</span>
                <span
                  className={
                    screenActive
                      ? "text-emerald-400 font-medium"
                      : "text-rose-400 font-medium"
                  }
                >
                  {screenActive ? "Sharing" : "Required"}
                </span>
              </div>
            </div>

            {mediaPromptError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {mediaPromptError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                data-testid="reconnect-media-btn"
                onClick={() => void handleReconnectMedia()}
                className="flex-1 py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
              >
                Enable Camera & Screen Share
              </button>
              <button
                type="button"
                onClick={() => void executeSubmission("MANUAL")}
                className="py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Submit & Exit Exam
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Back Navigation Blocked Modal */}
      {showBackBlockedModal && !isWorkspaceLocked && (
        <div
          data-testid="back-navigation-modal"
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  Back Navigation Disabled During Exam
                </h2>
                <p className="text-xs text-slate-400">
                  You cannot navigate back once the exam has started. To leave
                  the workspace, you must submit your exam first.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-end gap-3 pt-1">
              <button
                type="button"
                data-testid="stay-in-exam-btn"
                onClick={() => setShowBackBlockedModal(false)}
                className="py-2 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
              >
                Continue Exam
              </button>
              <button
                type="button"
                data-testid="submit-and-leave-btn"
                disabled={isSubmitting}
                onClick={() => void executeSubmission("MANUAL")}
                className="py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
              >
                Submit Exam & Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
