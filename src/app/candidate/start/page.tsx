"use client";

import React, { useState } from "react";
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
} from "lucide-react";
import { validateEmail } from "@/lib/validation/schemas";
import { saveSessionCredentials } from "@/lib/telemetry/storage";
import type { StartSessionResponse } from "@/types/assessment";

export default function CandidateOnboardingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [webcamConsent, setWebcamConsent] = useState(false);
  const [screenConsent, setScreenConsent] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    webcamConsent?: string;
    screenConsent?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function validateClientSide(): boolean {
    const errors: typeof fieldErrors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      errors.name = "Please enter your full name (at least 2 characters).";
    }
    if (!validateEmail(trimmedEmail)) {
      errors.email = "Please enter a valid email address (e.g. alex@company.com).";
    }
    if (!webcamConsent) {
      errors.webcamConsent =
        "You must acknowledge visual heartbeat monitoring consent to proceed.";
    }
    if (!screenConsent) {
      errors.screenConsent =
        "You must acknowledge tab focus and clipboard metadata monitoring consent.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleStartAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return; // Prevent accidental duplicate session creation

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

      router.push(`/candidate/assessment/${session.sessionId}`);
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
              SentinelEval Onboarding
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">
            Candidate Registration & Integrity Consent
          </h1>
          <p className="text-sm text-slate-400">
            Review the assessment rules and monitoring disclosures below. Your{" "}
            <strong className="text-slate-200">15-minute timer</strong> will
            only begin after validation succeeds and your session is created.
          </p>
        </div>

        <form
          onSubmit={handleStartAssessment}
          noValidate
          className="space-y-6 bg-slate-900/70 border border-slate-800 rounded-xl p-6 sm:p-8 shadow-xl"
        >
          {formError && (
            <div
              role="alert"
              data-testid="onboarding-error-banner"
              className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <span>{formError}</span>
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

          {/* Transparency & Consent Checkboxes */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-400">
              <Info className="w-4 h-4" />
              Mandatory Proctoring & Privacy Disclosures
            </div>

            {/* Webcam / Visual Heartbeat Consent */}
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
                  <div className="font-medium text-white flex items-center gap-2">
                    <Camera className="w-4 h-4 text-indigo-400" />
                    Webcam / Periodic Visual Heartbeat Consent{" "}
                    <span className="text-rose-400">*</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    I consent to periodic visual heartbeat monitoring every 30
                    seconds during the active assessment.{" "}
                    <span className="text-slate-300">
                      (Note: In this assessment environment, synthetic
                      placeholder heartbeat snapshots are generated—your
                      physical camera is never secretly activated or uploaded.)
                    </span>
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

            {/* Screen / Focus / Clipboard Metadata Consent */}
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
                  <div className="font-medium text-white flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-emerald-400" />
                    Screen, Window Focus & Clipboard Metadata Consent{" "}
                    <span className="text-rose-400">*</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    I consent to recording browser tab switches, window
                    focus/blur timestamps, and editor paste character counts for
                    assessment integrity review.{" "}
                    <span className="text-slate-300">
                      Actual clipboard text contents are never captured or
                      transmitted.
                    </span>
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
              className="w-full py-3 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-600/50 disabled:cursor-not-allowed text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-indigo-600/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Initializing Secure Session...
                </>
              ) : (
                "Accept & Begin 15-Minute Assessment"
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
