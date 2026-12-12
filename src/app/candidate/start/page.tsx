"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Camera,
  Monitor,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Info,
  CheckCircle2,
  Video,
} from "lucide-react";
import { validateEmail } from "@/lib/validation/schemas";
import { saveSessionCredentials } from "@/lib/telemetry/storage";
import {
  getActiveCameraStream,
  getActiveScreenStream,
  requestCameraStream,
  requestScreenShareStream,
} from "@/lib/proctoring/mediaStreamStore";
import type { StartSessionResponse } from "@/types/assessment";

export default function CandidateOnboardingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [webcamConsent, setWebcamConsent] = useState(false);
  const [screenConsent, setScreenConsent] = useState(false);

  // Compulsory hardware permissions state
  const [cameraGranted, setCameraGranted] = useState(false);
  const [screenGranted, setScreenGranted] = useState(false);
  const [isRequestingCamera, setIsRequestingCamera] = useState(false);
  const [isRequestingScreen, setIsRequestingScreen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    webcamConsent?: string;
    screenConsent?: string;
    cameraPermission?: string;
    screenPermission?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Attach live camera stream to preview video element and monitor unexpected track ending
  useEffect(() => {
    const existingCam = getActiveCameraStream();
    if (existingCam) {
      setCameraGranted(true);
      if (cameraPreviewRef.current) {
        cameraPreviewRef.current.srcObject = existingCam;
      }
      const track = existingCam.getVideoTracks()[0];
      if (track) {
        track.onended = () => setCameraGranted(false);
      }
    }

    const existingScreen = getActiveScreenStream();
    if (existingScreen) {
      setScreenGranted(true);
      const track = existingScreen.getVideoTracks()[0];
      if (track) {
        track.onended = () => setScreenGranted(false);
      }
    }
  }, [cameraGranted, screenGranted]);

  async function handleGrantCamera() {
    setMediaError(null);
    setFieldErrors((prev) => ({ ...prev, cameraPermission: undefined }));
    setIsRequestingCamera(true);
    try {
      const stream = await requestCameraStream();
      setCameraGranted(true);
      setWebcamConsent(true);
      if (cameraPreviewRef.current) {
        cameraPreviewRef.current.srcObject = stream;
      }
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => setCameraGranted(false);
      }
    } catch (err) {
      setCameraGranted(false);
      setMediaError(
        err instanceof Error
          ? `Camera permission denied or unavailable: ${err.message}. Camera access is compulsory to start the exam.`
          : "Camera permission was denied. Please allow camera access in your browser settings."
      );
    } finally {
      setIsRequestingCamera(false);
    }
  }

  async function handleGrantScreenShare() {
    setMediaError(null);
    setFieldErrors((prev) => ({ ...prev, screenPermission: undefined }));
    setIsRequestingScreen(true);
    try {
      const stream = await requestScreenShareStream();
      setScreenGranted(true);
      setScreenConsent(true);
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => setScreenGranted(false);
      }
    } catch (err) {
      setScreenGranted(false);
      setMediaError(
        err instanceof Error
          ? `Screen share permission denied or cancelled: ${err.message}. Screen sharing is compulsory to start the exam.`
          : "Screen share permission was denied. Please share your screen to proceed."
      );
    } finally {
      setIsRequestingScreen(false);
    }
  }

  function validateClientSide(): boolean {
    const errors: typeof fieldErrors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      errors.name = "Please enter your full name (at least 2 characters).";
    }
    if (!validateEmail(trimmedEmail)) {
      errors.email =
        "Please enter a valid email address (e.g. alex@company.com).";
    }

    // Re-verify live tracks right before session creation
    const liveCam = Boolean(getActiveCameraStream());
    const liveScreen = Boolean(getActiveScreenStream());
    setCameraGranted(liveCam);
    setScreenGranted(liveScreen);

    if (!liveCam) {
      errors.cameraPermission =
        "Compulsory: You must grant live camera permission before starting the exam.";
    }
    if (!liveScreen) {
      errors.screenPermission =
        "Compulsory: You must grant active screen-share permission before starting the exam.";
    }
    if (!webcamConsent) {
      errors.webcamConsent =
        "You must check the webcam monitoring consent acknowledgement.";
    }
    if (!screenConsent) {
      errors.screenConsent =
        "You must check the screen monitoring, copy-paste, and tab-limit rules consent.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleStartAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setFormError(null);
    if (!validateClientSide()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/sessions/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          webcamConsent,
          screenConsent,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(
          data?.error?.message ||
            "Unable to initialize assessment session. Please check your inputs."
        );
        setIsSubmitting(false);
        return;
      }

      const session = data as StartSessionResponse;
      saveSessionCredentials({
        sessionId: session.sessionId,
        sessionToken: session.sessionToken,
        startedAt: session.startedAt,
        expiresAt: session.expiresAt,
      });

      router.replace(`/candidate/assessment/${session.sessionId}`);
    } catch {
      setFormError(
        "Network error while creating session. Please verify connectivity and try again."
      );
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950">
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            <span className="font-semibold text-sm text-white">
              SentinelEval Proctored Setup
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">
            Candidate Registration & Hardware Verification
          </h1>
          <p className="text-sm text-slate-400">
            Both <strong className="text-slate-200">Live Camera</strong> and{" "}
            <strong className="text-slate-200">Screen Share</strong> permissions
            are compulsory. Your{" "}
            <strong className="text-slate-200">15-minute timer</strong> starts
            only after permissions are verified and your session is created.
          </p>
        </div>

        <form
          onSubmit={handleStartAssessment}
          noValidate
          className="space-y-6 bg-slate-900/70 border border-slate-800 rounded-xl p-6 sm:p-8 shadow-xl"
        >
          {(formError || mediaError) && (
            <div
              role="alert"
              data-testid="onboarding-error-banner"
              className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <span>{formError || mediaError}</span>
            </div>
          )}

          {/* Candidate Identity */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="candidate-name"
                className="block text-sm font-medium text-slate-200 mb-1.5"
              >
                Candidate Full Name <span className="text-rose-400">*</span>
              </label>
              <input
                id="candidate-name"
                data-testid="input-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Priya Sharma"
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:opacity-50"
              />
              {fieldErrors.name && (
                <p
                  data-testid="error-name"
                  className="mt-1.5 text-xs text-rose-400"
                >
                  {fieldErrors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="candidate-email"
                className="block text-sm font-medium text-slate-200 mb-1.5"
              >
                Candidate Email Address <span className="text-rose-400">*</span>
              </label>
              <input
                id="candidate-email"
                data-testid="input-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. priya.sharma@example.com"
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:opacity-50"
              />
              {fieldErrors.email && (
                <p
                  data-testid="error-email"
                  className="mt-1.5 text-xs text-rose-400"
                >
                  {fieldErrors.email}
                </p>
              )}
            </div>
          </div>

          <hr className="border-slate-800" />

          {/* Step 2: Compulsory Browser Media Permissions */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-400">
              <Video className="w-4 h-4" />
              Compulsory Hardware Permissions (Required to Proceed)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Camera Permission Card */}
              <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white flex items-center gap-2">
                      <Camera className="w-4 h-4 text-indigo-400" />
                      1. Webcam Access
                    </span>
                    {cameraGranted && (
                      <span
                        data-testid="camera-granted-badge"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">
                    Your camera must remain ON continuously throughout the exam.
                  </p>
                </div>

                {/* Live Camera Preview Box */}
                <div className="relative w-full h-28 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden flex items-center justify-center">
                  <video
                    ref={cameraPreviewRef}
                    data-testid="onboarding-camera-preview"
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      cameraGranted ? "block" : "hidden"
                    }`}
                  />
                  {!cameraGranted && (
                    <span className="text-xs text-slate-500">
                      Camera preview off
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="grant-camera-btn"
                  disabled={isRequestingCamera || cameraGranted || isSubmitting}
                  onClick={() => void handleGrantCamera()}
                  className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    cameraGranted
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-default"
                      : "bg-indigo-600 hover:bg-indigo-500 text-white"
                  }`}
                >
                  {isRequestingCamera ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Requesting Camera...
                    </>
                  ) : cameraGranted ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Camera Connected
                    </>
                  ) : (
                    "Grant Camera Permission"
                  )}
                </button>
                {fieldErrors.cameraPermission && (
                  <p
                    data-testid="error-camera-permission"
                    className="text-xs text-rose-400"
                  >
                    {fieldErrors.cameraPermission}
                  </p>
                )}
              </div>

              {/* Screen Share Permission Card */}
              <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white flex items-center gap-2">
                      <Monitor className="w-4 h-4 text-emerald-400" />
                      2. Screen Share
                    </span>
                    {screenGranted && (
                      <span
                        data-testid="screen-granted-badge"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Sharing
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">
                    Active screen sharing is required to enter and remain in the
                    workspace.
                  </p>
                </div>

                <div className="w-full h-28 rounded-lg bg-slate-900 border border-slate-800 flex flex-col items-center justify-center px-3 text-center">
                  {screenGranted ? (
                    <div className="space-y-1">
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                      <span className="text-xs text-emerald-300 font-medium">
                        Screen Stream Verified
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">
                      No screen shared yet
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="grant-screen-btn"
                  disabled={isRequestingScreen || screenGranted || isSubmitting}
                  onClick={() => void handleGrantScreenShare()}
                  className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    screenGranted
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-default"
                      : "bg-indigo-600 hover:bg-indigo-500 text-white"
                  }`}
                >
                  {isRequestingScreen ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Requesting Screen...
                    </>
                  ) : screenGranted ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Screen Share Active
                    </>
                  ) : (
                    "Grant Screen Share"
                  )}
                </button>
                {fieldErrors.screenPermission && (
                  <p
                    data-testid="error-screen-permission"
                    className="text-xs text-rose-400"
                  >
                    {fieldErrors.screenPermission}
                  </p>
                )}
              </div>
            </div>
          </div>

          <hr className="border-slate-800" />

          {/* Transparency & Strict Proctoring Rules Consent */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-400">
              <Info className="w-4 h-4" />
              Proctoring Rules & Consent Acknowledgements
            </div>

            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800">
              <label className="flex items-start gap-3.5 cursor-pointer">
                <input
                  id="consent-webcam"
                  data-testid="checkbox-webcam-consent"
                  type="checkbox"
                  checked={webcamConsent}
                  onChange={(e) => setWebcamConsent(e.target.checked)}
                  disabled={isSubmitting}
                  className="mt-1 w-4 h-4 rounded border-slate-600 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="text-sm">
                  <div className="font-medium text-white">
                    Continuous Live Camera Monitoring Consent{" "}
                    <span className="text-rose-400">*</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    I consent to keeping my webcam continuously ON while the
                    exam is in progress, with periodic 30-second proctoring
                    heartbeats.
                  </p>
                </div>
              </label>
              {fieldErrors.webcamConsent && (
                <p
                  data-testid="error-webcam-consent"
                  className="mt-2 text-xs text-rose-400 pl-7"
                >
                  {fieldErrors.webcamConsent}
                </p>
              )}
            </div>

            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800">
              <label className="flex items-start gap-3.5 cursor-pointer">
                <input
                  id="consent-screen"
                  data-testid="checkbox-screen-consent"
                  type="checkbox"
                  checked={screenConsent}
                  onChange={(e) => setScreenConsent(e.target.checked)}
                  disabled={isSubmitting}
                  className="mt-1 w-4 h-4 rounded border-slate-600 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="text-sm">
                  <div className="font-medium text-white">
                    Screen Share, External Paste Block, 3-Tab-Switch Limit &
                    Navigation Lock <span className="text-rose-400">*</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    I understand and accept that: (1) external copy-paste is{" "}
                    <strong className="text-slate-300">blocked</strong>{" "}
                    (copy/paste inside my own code editor is allowed), (2) only{" "}
                    <strong className="text-slate-300">
                      3 tab-switch warnings
                    </strong>{" "}
                    are permitted before automatic submission, and (3) browser
                    back navigation is locked until I submit the exam.
                  </p>
                </div>
              </label>
              {fieldErrors.screenConsent && (
                <p
                  data-testid="error-screen-consent"
                  className="mt-2 text-xs text-rose-400 pl-7"
                >
                  {fieldErrors.screenConsent}
                </p>
              )}
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              data-testid="start-assessment-submit"
              disabled={isSubmitting}
              className="w-full py-3 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-indigo-600/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Initializing Proctored Session...
                </>
              ) : !cameraGranted || !screenGranted ? (
                "Grant Camera & Screen Share Above to Proceed"
              ) : (
                "Accept & Begin 15-Minute Proctored Exam"
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
