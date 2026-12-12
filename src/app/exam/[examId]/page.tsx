"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Camera,
  Mic,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Clock,
  FileQuestion,
  Info,
} from "lucide-react";
import {
  CAMERA_CHECK_THRESHOLDS,
  type ProctoringConfig,
} from "@/config/proctoring";
import {
  getActiveCameraStream, getActiveScreenStream, requestScreenShareStream,
  requestCameraStream,
} from "@/lib/proctoring/mediaStreamStore";
import {calibrate,calibration} from "@/lib/proctoring/landmarks";
import { analyzeRgbaFramePixels } from "@/lib/proctoring/evidenceMonitor";
import { saveSessionCredentials } from "@/lib/telemetry/storage";

interface PublicExamInfo {
  id: string;
  title: string;
  description: string;
  instructions: string;
  durationMinutes: number;
  startsAt: string | null;
  endsAt: string | null;
  questionCount: number;
  totalMarks: number;
  negativeMarking: boolean;
  windowState: "OPEN" | "NOT_OPEN" | "CLOSED";
  proctoring: ProctoringConfig;
}

interface CameraCheckResult {
  brightness: number;
  contrast: number;
  faceCheck: "PASSED" | "FAILED" | "UNAVAILABLE" | "SKIPPED";
  capturedAt: string;
  message: string;
}

export default function CandidateExamStartPage() {
  const params = useParams<{ examId: string }>();
  const router = useRouter();
  const examId = params.examId;

  const [exam, setExam] = useState<PublicExamInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);

  const [cameraGranted, setCameraGranted] = useState(false);
  const [micGranted, setMicGranted] = useState(false);
  const [checkingCamera, setCheckingCamera] = useState(false);
  const [cameraCheck, setCameraCheck] = useState<CameraCheckResult | null>(
    null
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [sharing,setSharing]=useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    fetch(`/api/public/exams/${examId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error?.message || "Exam not found");
        setExam(data as PublicExamInfo);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Unable to load exam");
      })
      .finally(() => setLoading(false));
  }, [examId]);

  useEffect(() => {
    const existing = getActiveCameraStream();
    if (existing && videoRef.current) {
      videoRef.current.srcObject = existing;
      setCameraGranted(true);
    }
  }, [cameraGranted]);

  async function enterFullscreen(){
    if(!exam?.proctoring.fullscreenRequired || document.fullscreenElement)return;
    if(!document.fullscreenEnabled)throw Error("Fullscreen is unavailable on this device. Contact your recruiter.");
    await document.documentElement.requestFullscreen();
  }

  async function shareScreen(){
    setFormError(null);
    try{
      const stream=await requestScreenShareStream();
      stream.getVideoTracks()[0].addEventListener("ended",()=>setSharing(false),{once:true});
      setSharing(true);
    }catch(err){setFormError(err instanceof Error && err.message ? err.message : "Screen sharing was not granted. Select your entire screen to continue.")}
  }

  async function handleRunCameraCheck() {
    setFormError(null);
    setCameraCheck(null);
    setCheckingCamera(true);
    try {
      if(!window.isSecureContext) throw new Error("Camera access requires HTTPS. Ask your recruiter for a secure invitation link.");
      await enterFullscreen();
      const stream = await requestCameraStream();
      setCameraGranted(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      if (exam?.proctoring.micRequired) {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        micStream.getTracks().forEach((t) => t.stop());
        setMicGranted(true);
      }

      // Wait briefly for first frame to decode, then sample brightness, contrast & face presence
      await new Promise((r) =>
        setTimeout(r, CAMERA_CHECK_THRESHOLDS.sampleIntervalMs)
      );

      const video = videoRef.current;
      if (!video?.videoWidth || !video.videoHeight) throw new Error("Wait for a live camera preview and retry.");
      let brightness = 120;
      let contrast = 32;
      let faceCheck: CameraCheckResult["faceCheck"] = "FAILED";
      let message = "Camera frame unavailable. Retry the check.";

      if (video && video.videoWidth > 0 && video.videoHeight > 0) {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 120;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const metrics = analyzeRgbaFramePixels(
            data.data,
            canvas.width,
            canvas.height
          );
          brightness = Math.round(metrics.meanBrightness);
          contrast = Math.round(metrics.luminanceStdDev);

          const tooDark = brightness < CAMERA_CHECK_THRESHOLDS.minBrightness;
          const tooBright = brightness > CAMERA_CHECK_THRESHOLDS.maxBrightness;
          const tooFlat = contrast < CAMERA_CHECK_THRESHOLDS.minContrast;

          if (tooDark || tooFlat) {
            faceCheck = "FAILED";
            message =
              "Camera feed is too dark or covered. Improve room lighting or uncover the lens and re-check.";
          } else if (tooBright) {
            faceCheck = "FAILED";
            message =
              "Camera feed is overexposed/backlit. Adjust lighting and re-check.";
          } else {
            try{
              const count=await calibrate(video,examId);
              if(count!==1){
                faceCheck="FAILED";
                message=count && count>1?"Multiple faces visible. Please be alone and retry.":"Center your face in the camera and try again.";
              }else {faceCheck="PASSED";message="Camera ready. Neutral head position calibrated."; }
            }catch{
              faceCheck="PASSED";message="Lighting passed. Face tracking unavailable. You can continue.";
            }
          }
        }
      }

      setCameraCheck({
        brightness,
        contrast,
        faceCheck,
        capturedAt: new Date().toISOString(),
        message,
      });
    } catch (err) {
      setCameraGranted(false);
      setFormError(
        err instanceof Error
          ? `Camera/Mic permission error: ${err.message}`
          : "Camera permission is required to complete the pre-exam check."
      );
    } finally {
      setCheckingCamera(false);
    }
  }

  async function handleStartExam(e: React.FormEvent) {
    e.preventDefault();
    if (!exam || starting) return;
    setFormError(null);

    if (exam.proctoring.cameraRequired) {
      if (!cameraCheck || cameraCheck.faceCheck !== "PASSED") {
        setFormError(
          "Please complete and pass the pre-exam camera check before starting."
        );
        return;
      }
    }

    if(!consent){setFormError("Review and accept the monitoring disclosure before starting.");return}
    if(exam.proctoring.screenShareRequired && !getActiveScreenStream()){
      setFormError("Please share your screen before starting.");return
    }
    if(exam.proctoring.cameraRequired && !getActiveCameraStream()){
      setFormError("Reconnect your camera and repeat the camera check.");return
    }
    setStarting(true);
    try {
      await enterFullscreen();
      const res = await fetch(`/api/public/exams/${examId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          consent,
          screenGranted:!!getActiveScreenStream(),
          cameraCheck: cameraCheck
            ? {
                brightness: cameraCheck.brightness,
                contrast: cameraCheck.contrast,
                faceCheck: cameraCheck.faceCheck,
                capturedAt: cameraCheck.capturedAt,
              }
            : { faceCheck: "SKIPPED" },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error?.message || "Unable to start exam.");
        setStarting(false);
        return;
      }

      saveSessionCredentials({
        sessionId: data.sessionId,
        sessionToken: data.sessionToken,
        startedAt: data.startedAt,
        expiresAt: data.expiresAt,
      });

      const neutral=calibration.get(examId);
      if(neutral)calibration.set(data.sessionId,neutral);
      calibration.delete(examId);
      router.replace(`/exam/${examId}/attempt/${data.sessionId}`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to start exam. Please try again.");
      setStarting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
        <span className="text-sm">Loading exam instructions...</span>
      </div>
    );
  }

  if (loadError || !exam) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="text-lg font-semibold text-white">Exam Unavailable</h1>
          <p className="text-sm text-slate-400">
            {loadError || "This exam link is invalid or not published."}
          </p>
          <Link
            href="/"
            className="inline-block px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950">
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            <span className="font-semibold text-sm text-white">
              SentinelEval
            </span>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            {exam.durationMinutes} min • {exam.questionCount} questions •{" "}
            {exam.totalMarks} marks
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-10 space-y-6">
        {/* Instructions Card */}
        <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4">
          <div>
            <h1
              data-testid="public-exam-title"
              className="text-2xl font-bold text-white"
            >
              {exam.title}
            </h1>
            {exam.description && (
              <p className="text-sm text-slate-400 mt-1">{exam.description}</p>
            )}
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-indigo-400" />
              Duration: {exam.durationMinutes} minutes
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileQuestion className="w-4 h-4 text-emerald-400" />
              {exam.questionCount} questions ({exam.totalMarks} total marks)
            </span>
            {exam.negativeMarking && (
              <span className="text-amber-300 font-medium">
                Negative marking enabled for wrong MCQs
              </span>
            )}
          </div>

          {exam.instructions && (
            <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 whitespace-pre-line leading-relaxed">
              <div className="font-semibold text-indigo-300 mb-1 uppercase tracking-wider text-[11px]">
                Instructions
              </div>
              {exam.instructions}
            </div>
          )}

          {exam.windowState !== "OPEN" && (
            <div className="p-3.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs">
              {exam.windowState === "NOT_OPEN"
                ? `This exam opens at ${new Date(exam.startsAt!).toLocaleString()}.`
                : "The submission window for this exam has closed."}
            </div>
          )}
        </div>

        {/* Registration + Pre-Exam Camera Check Form */}
        <form
          onSubmit={handleStartExam}
          className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5"
        >
          {formError && (
            <div
              role="alert"
              data-testid="exam-start-error"
              className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Full Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                data-testid="exam-candidate-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Riya Patel"
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email Address <span className="text-rose-400">*</span>
              </label>
              <input
                type="email"
                required
                data-testid="exam-candidate-email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. riya@example.com"
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>
          </div>

          {/* Pre-exam Camera Check */}
          {exam.proctoring.cameraRequired && (
            <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-400" />
                  Pre-Exam Camera & Lighting Check
                  {exam.proctoring.micRequired && (
                    <span className="inline-flex items-center gap-1 text-slate-400 font-normal">
                      <Mic className="w-3.5 h-3.5" /> + Mic Permission
                    </span>
                  )}
                </div>

                {cameraCheck && (
                  <span
                    data-testid="camera-check-badge"
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      cameraCheck.faceCheck === "PASSED"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {cameraCheck.faceCheck} (Brightness:{" "}
                    {cameraCheck.brightness}, Contrast: {cameraCheck.contrast})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden flex items-center justify-center">
                  <video
                    ref={videoRef}
                    data-testid="pre-exam-camera-video"
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      cameraGranted ? "block" : "hidden"
                    }`}
                  />
                  {!cameraGranted && (
                    <span className="text-xs text-slate-500">
                      Camera preview inactive
                    </span>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <p className="text-slate-400 leading-relaxed">
                    {cameraCheck
                      ? cameraCheck.message
                      : "Look straight ahead for a few seconds. Running the check processes your face locally for calibration."}
                  </p>
                  {exam.proctoring.micRequired && micGranted && (
                    <p className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Microphone permission verified (audio is not recorded).
                    </p>
                  )}
                  <button
                    type="button"
                    data-testid="run-camera-check-btn"
                    disabled={checkingCamera}
                    onClick={() => void handleRunCameraCheck()}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium inline-flex items-center gap-2"
                  >
                    {checkingCamera ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Checking Lighting & Face...
                      </>
                    ) : cameraCheck?.faceCheck === "PASSED" ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Re-run Camera Check
                      </>
                    ) : (
                      exam.proctoring.fullscreenRequired?"Enter fullscreen and check camera":"Run Camera Check"
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Explicit Privacy & Proctoring Consent */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
              <Info className="w-3.5 h-3.5" />
              What is captured & Proctoring Disclosure
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {exam.proctoring.cameraRequired && (exam.proctoring.face.enabled || exam.proctoring.gaze.enabled || exam.proctoring.phone.enabled) &&
                <span>During the exam we send up to two webcam frames per second and limited landmark measurements to the exam server for
                {exam.proctoring.face.enabled && " face count and head pose"}
                {exam.proctoring.gaze.enabled && " gaze"}
                {exam.proctoring.phone.enabled && " phone and hand context"} checks. We retain sample counts, last processing time and check availability. Only event images are saved. You can request gaze accommodations from your recruiter. </span>}
              {exam.proctoring.screenShareRequired && "Screen sharing is required. We check stream availability and log interruptions. No screen video is stored. "}
              Answers are autosaved. We log copy, paste and context menu attempts without clipboard contents.
              {exam.proctoring.clipboard.blockExternalPaste && " Paste is blocked."}
              {exam.proctoring.clipboard.blockRightClick && " Right-click is blocked."}
              {exam.proctoring.tabSwitch.enabled && " The exam locks when you leave the window. We log hidden pages, sustained focus loss and extended displays where supported."}
              {exam.proctoring.fullscreenRequired && " Fullscreen is required and exits are logged."}
              {exam.proctoring.tabSwitch.enabled && exam.proctoring.tabSwitch.autoSubmit &&
                ` After ${exam.proctoring.tabSwitch.maxViolations} hidden page events your saved answers are automatically submitted.`}
              {exam.proctoring.cameraRequired && " We log camera interruptions and save webcam stills at events when available. No audio or continuous video is recorded."}
              {" "}Browsers cannot detect or block every action. Monitoring never automatically fails you.
              Contact your recruiter to appeal a flag or request deletion. Event retention is{" "}
              {exam.proctoring.retentionDays} days.
            </p>
            <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                data-testid="exam-consent-checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 rounded border-slate-600 bg-slate-900 text-indigo-600"
              />
              <span>
                I consent to these monitoring rules and confirm I am taking this
                assessment independently.
              </span>
            </label>
          </div>

          {exam.proctoring.screenShareRequired && <button type="button" onClick={shareScreen} data-testid="exam-screen-share" className="rounded-lg p-3 bg-indigo-600 text-sm w-full" disabled={sharing}>
            {sharing?"Screen sharing active":"Share screen"}
          </button>}
          <button
            type="submit"
            data-testid="exam-start-submit-btn"
            disabled={starting || exam.windowState !== "OPEN"}
            className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            {starting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Starting Exam...
              </>
            ) : (
              "Begin Exam"
            )}
          </button>
        </form>
      </main>
    </div>
  );
}
