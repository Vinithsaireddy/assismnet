"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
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
  Eye,
} from "lucide-react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { CountdownTimer } from "@/components/timer/CountdownTimer";
import { ProblemPanel } from "@/components/candidate/ProblemPanel";
import { ASSESSMENT_PROBLEM, type CodingProblem } from "@/lib/problem";
import {
  TelemetryQueueManager,
  buildClipboardPastePayload,
  buildSyntheticSnapshotPayload,
} from "@/lib/telemetry/queue";
import {
  loadSessionCredentials,
  loadLocalDraft,
  saveLocalDraft,
  savePendingSubmissionRecovery,
  loadPendingSubmissionRecovery,
  clearPendingSubmissionRecovery,
} from "@/lib/telemetry/storage";
import type { SessionStatus, SupportedLanguage } from "@/types/assessment";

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

  // Monitoring & telemetry indicators
  const [pendingTelemetryCount, setPendingTelemetryCount] = useState(0);
  const [telemetrySyncError, setTelemetrySyncError] = useState<string | null>(
    null
  );
  const [heartbeatCount, setHeartbeatCount] = useState(0);

  const sessionTokenRef = useRef<string>("");
  const telemetryQueueRef = useRef<TelemetryQueueManager | null>(null);
  const submitInFlightRef = useRef<boolean>(false);
  const latestCodeRef = useRef<string>(code);
  const latestLangRef = useRef<SupportedLanguage>(language);

  useEffect(() => {
    latestCodeRef.current = code;
  }, [code]);

  useEffect(() => {
    latestLangRef.current = language;
  }, [language]);

  // Core idempotent submission handler (used by manual submit, auto-expiration, and offline recovery retry)
  const executeSubmission = useCallback(
    async (source: "MANUAL" | "AUTO_EXPIRATION") => {
      if (submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      setIsSubmitting(true);
      setSubmissionRecoveryError(null);

      if (source === "AUTO_EXPIRATION") {
        setIsWorkspaceLocked(true);
        setExpirationNotice(
          "Time has expired (00:00). Your editor is locked and your latest code is being submitted automatically..."
        );
      }

      const payloadCode = latestCodeRef.current;
      const payloadLang = latestLangRef.current;

      try {
        // Flush any queued integrity telemetry best-effort without blocking submission on failure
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
          router.push(
            `/candidate/result/${sessionId}?status=${encodeURIComponent(
              data.status || (source === "AUTO_EXPIRATION" ? "EXPIRED" : "SUBMITTED")
            )}`
          );
          return;
        }

        // 409 Conflict: Session already finalized (e.g. concurrent auto+manual submit or double-click)
        if (res.status === 409) {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          const existingStatus = data?.error?.details?.status || "SUBMITTED";
          router.push(
            `/candidate/result/${sessionId}?status=${encodeURIComponent(
              existingStatus
            )}`
          );
          return;
        }

        // 410 Gone: Server deadline + grace window exceeded
        if (res.status === 410) {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
          setExpirationNotice(
            "This assessment session has expired on the server and is now closed."
          );
          router.push(`/candidate/result/${sessionId}?status=EXPIRED`);
          return;
        }

        throw new Error(
          data?.error?.message || `Submission failed (HTTP ${res.status})`
        );
      } catch (err) {
        // Network drop or transient server failure: preserve local recovery copy!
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

  // 1. Load authoritative session state on mount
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
        setSessionState(loaded);

        // Authoritative server status check: local recovery data never overrides authoritative server finalization
        if (loaded.status !== "IN_PROGRESS") {
          clearPendingSubmissionRecovery(sessionId);
          setIsWorkspaceLocked(true);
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

        // Check if there was an unconfirmed submission recovery waiting to retry
        const pendingRecovery = loadPendingSubmissionRecovery(sessionId);
        if (pendingRecovery) {
          setCode(pendingRecovery.submittedCode);
          setLanguage(pendingRecovery.language);
          setSubmissionRecoveryError(
            "An earlier submission attempt was interrupted before server confirmation. Click Retry Now to finalize."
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
  }, [router, sessionId]);

  // 2. Initialize Integrity Telemetry Listeners (Blur/Focus, VisibilityChange, 30s Synthetic Heartbeat)
  useEffect(() => {
    if (!sessionState || sessionState.status !== "IN_PROGRESS" || isWorkspaceLocked) {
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

    const handleWindowBlur = () => {
      queue.recordFocusChange("integrity_blur", "window.blur");
    };

    const handleWindowFocus = () => {
      queue.recordFocusChange("integrity_focus", "window.focus");
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        queue.recordFocusChange("integrity_blur", "document.visibilitychange");
      } else if (document.visibilityState === "visible") {
        queue.recordFocusChange("integrity_focus", "document.visibilitychange");
      }
    };

    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Periodic 30-second synthetic visual snapshot heartbeat
    let seq = 0;
    const emitHeartbeat = () => {
      seq += 1;
      setHeartbeatCount(seq);
      const snap = buildSyntheticSnapshotPayload(seq, latestLangRef.current);
      queue.enqueue(snap);
    };

    // Emit initial baseline heartbeat after 2 seconds, then strictly every 30 seconds
    const initialHeartbeatTimeout = setTimeout(emitHeartbeat, 2000);
    const heartbeatInterval = setInterval(emitHeartbeat, 30_000);

    // Automatic online recovery retry if an auto-submission failed while offline
    const handleOnlineRecovery = () => {
      const pending = loadPendingSubmissionRecovery(sessionId);
      if (pending && !submitInFlightRef.current) {
        void executeSubmission(pending.submissionSource);
      }
    };
    window.addEventListener("online", handleOnlineRecovery);

    return () => {
      clearTimeout(initialHeartbeatTimeout);
      clearInterval(heartbeatInterval);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnlineRecovery);
      void queue.flush();
      queue.stop();
    };
  }, [executeSubmission, isWorkspaceLocked, sessionId, sessionState]);

  // 3. Debounced server draft sync every 8 seconds when code changes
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

  function handleEditorPaste(characterCount: number) {
    const payload = buildClipboardPastePayload(characterCount, "code_editor");
    telemetryQueueRef.current?.enqueue(payload);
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
          <p data-testid="workspace-auth-error" className="text-sm text-slate-400">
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

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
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

          {/* Visible Monitoring Indicator */}
          <div
            data-testid="proctoring-indicator"
            title="Focus transitions, paste character counts, and 30s synthetic visual heartbeats are active"
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <Eye className="w-3.5 h-3.5" />
            <span>Proctoring Active</span>
            {heartbeatCount > 0 && (
              <span className="text-emerald-400/80 font-mono text-[11px]">
                (HB #{heartbeatCount})
              </span>
            )}
          </div>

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

        {/* Right Controls: Status, Language, Timer, Submit */}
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
                Submit Code
              </>
            )}
          </button>
        </div>
      </header>

      {/* Expiration or Offline Recovery Alert Banners */}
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
        {/* Left Panel: Problem Description */}
        <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-800 min-h-0 overflow-hidden">
          <ProblemPanel problem={sessionState.problem} />
        </div>

        {/* Right Panel: Coding Workspace */}
        <div className="lg:col-span-7 flex flex-col min-h-0 overflow-hidden bg-slate-950">
          {/* Editor Toolbar */}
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
                disabled={isWorkspaceLocked || isSubmitting}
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
                Local Draft Saved
              </span>
              <span className="hidden sm:inline text-slate-500">
                Code recorded for human review (not auto-executed)
              </span>
            </div>
          </div>

          <CodeEditor
            code={code}
            language={language}
            disabled={isWorkspaceLocked || isSubmitting}
            onChange={setCode}
            onPasteDetected={handleEditorPaste}
          />
        </div>
      </main>
    </div>
  );
}
