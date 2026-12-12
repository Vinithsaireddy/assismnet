"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Send,
  Loader2,
  CheckCircle2,
  WifiOff,
  Lock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Play,
  XCircle,
} from "lucide-react";
import { CountdownTimer } from "@/components/timer/CountdownTimer";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { loadSessionCredentials } from "@/lib/telemetry/storage";
import {
  getActiveCameraStream,
  requestCameraStream,
  stopAllProctoringStreams,
} from "@/lib/proctoring/mediaStreamStore";
import { ExamMonitor } from "@/components/ExamMonitor";
import type { ProctoringConfig } from "@/config/proctoring";
import type { CodingLanguage, QuestionType } from "@/types/exam";
import type { SessionStatus } from "@/types/assessment";

interface CandidateQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  marks: number;
  difficulty: string;
  tags: string[];
  options?: Array<{ id: string; text: string }>;
  maxWords?: number | null;
  languages?: CodingLanguage[];
  starterCode?: Partial<Record<CodingLanguage, string>>;
  timeLimitMs?: number;
  memoryLimitMb?: number;
  visibleTestCases?: Array<{
    id: string;
    input: string;
    expectedOutput: string;
  }>;
}

interface AttemptViewPayload {
  sessionId: string;
  status: SessionStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  serverNow: string;
  candidateName: string;
  exam: {
    id: string;
    title: string;
    instructions: string;
    durationMinutes: number;
    negativeMarking: boolean;
    proctoring: ProctoringConfig;
  };
  questions: CandidateQuestion[];
  answers: Record<string, { response: unknown; updatedAt: string }>;
}

const DRAFT_CACHE_PREFIX = "proctor_exam_answers_";

export default function CandidateExamWorkspacePage() {
  const params = useParams<{ examId: string; sessionId: string }>();
  const router = useRouter();
  const { examId, sessionId } = params;

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [view, setView] = useState<AttemptViewPayload | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, unknown>>({});

  const [saveStatus, setSaveStatus] = useState<"IDLE" | "SAVING" | "SAVED" | "OFFLINE">("IDLE");
  const [submitting, setSubmitting] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready,setReady]=useState(false);
  const [cameraError,setCameraError]=useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [runningCode, setRunningCode] = useState(false);
  const [runResultByQ, setRunResultByQ] = useState<
    Record<
      string,
      {
        supported: boolean;
        reason?: string;
        passedCount: number;
        totalCount: number;
        results: Array<{
          testCaseId: string;
          passed: boolean;
          expectedOutput?: string;
          actualOutput: string;
          stderr: string;
          timedOut: boolean;
          runtimeMs: number;
        }>;
      }
    >
  >({});

  const tokenRef = useRef("");
  const dirtySetRef = useRef<Set<string>>(new Set());
  const responsesRef = useRef<Record<string, unknown>>({});
  const submitInFlightRef = useRef(false);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);

  // Persist local cache for disconnect recovery
  const persistLocalCache = useCallback(
    (next: Record<string, unknown>) => {
      try {
        window.localStorage.setItem(
          `${DRAFT_CACHE_PREFIX}${sessionId}`,
          JSON.stringify(next)
        );
      } catch {
        // ignore storage quota errors
      }
    },
    [sessionId]
  );

  // Flush dirty answers to backend
  const flushDirtyAnswers = useCallback(async () => {
    const ids = Array.from(dirtySetRef.current);
    if (ids.length === 0 || !tokenRef.current || locked) return;

    setSaveStatus("SAVING");
    const batch = ids.map((questionId) => ({
      questionId,
      response: responsesRef.current[questionId],
    }));

    try {
      const res = await fetch(`/api/exam-attempts/${sessionId}/answers`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-session-token": tokenRef.current,
        },
        body: JSON.stringify({ answers: batch }),
      });

      if (res.ok) {
        ids.forEach((id) => dirtySetRef.current.delete(id));
        setSaveStatus("SAVED");
      } else if (res.status === 409 || res.status === 410) {
        setLocked(true);
      } else {
        setSaveStatus("OFFLINE");
      }
    } catch {
      setSaveStatus("OFFLINE");
    }
  }, [locked, sessionId]);

  useEffect(() => {
    let cancelled = false;

    async function loadAttempt() {
      const creds = loadSessionCredentials(sessionId);
      if (!creds?.sessionToken) {
        setAuthError(
          "Missing session token. Please open the exam link and register first."
        );
        setLoading(false);
        return;
      }
      tokenRef.current = creds.sessionToken;

      try {
        const res = await fetch(`/api/exam-attempts/${sessionId}`, {
          headers: { "x-session-token": creds.sessionToken },
        });
        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setAuthError(data?.error?.message || "Unable to load exam attempt.");
            setLoading(false);
          }
          return;
        }
        if (cancelled) return;

        const loaded = data as AttemptViewPayload;
        if(loaded.exam.id!==examId || loaded.sessionId!==sessionId){
          setAuthError("This attempt belongs to a different exam.");
          setLoading(false);
          return;
        }
        if (loaded.status !== "IN_PROGRESS") {
          stopAllProctoringStreams();
          router.replace(
            `/candidate/result/${sessionId}?status=${loaded.status}`
          );
          return;
        }

        // Merge server-saved answers with any unsynced localStorage backup
        const merged: Record<string, unknown> = {};
        for (const [qid, entry] of Object.entries(loaded.answers || {})) {
          merged[qid] = entry.response;
        }
        try {
          const cachedRaw = window.localStorage.getItem(
            `${DRAFT_CACHE_PREFIX}${sessionId}`
          );
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw) as Record<string, unknown>;
            for (const [qid, val] of Object.entries(cached)) {
              if (merged[qid] === undefined && val !== undefined) {
                merged[qid] = val;
                dirtySetRef.current.add(qid);
              }
            }
          }
        } catch {
          // ignore
        }

        // Pre-populate starter code for coding questions without saved responses
        for (const q of loaded.questions) {
          if (q.type === "CODING" && !merged[q.id]) {
            const defaultLang = q.languages?.[0] ?? "python";
            merged[q.id] = {
              language: defaultLang,
              code: q.starterCode?.[defaultLang] ?? "",
            };
          }
        }

        setView(loaded);
        setResponses(merged);
        setLoading(false);

        if (loaded.exam.proctoring.cameraRequired) {
          const stream =
            getActiveCameraStream() ||
            (await requestCameraStream().catch(() => null));
          if (stream && !cancelled) {
            setCameraActive(true);
            if (camVideoRef.current) {
              camVideoRef.current.srcObject = stream;
              void camVideoRef.current.play().catch(()=>setCameraActive(false));
            }
          }
        }
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled) {
          setAuthError("Network error loading exam attempt.");
          setLoading(false);
        }
      }
    }

    void loadAttempt();
    return () => {
      cancelled = true;
    };
  }, [router, sessionId, examId]);

  // Attach camera stream once video mounts
  useEffect(() => {
    const stream = getActiveCameraStream();
    if (stream && camVideoRef.current && camVideoRef.current.srcObject !== stream) {
      camVideoRef.current.srcObject = stream;
      setCameraActive(true);
    }
  }, [loading, view]);

  // Debounced autosave every 1.2s + flush when coming back online
  useEffect(() => {
    if (!view || locked) return;
    const t = setTimeout(() => {
      void flushDirtyAnswers();
    }, 1200);
    return () => clearTimeout(t);
  }, [responses, view, locked, flushDirtyAnswers]);

  useEffect(() => {
    const onOnline = () => void flushDirtyAnswers();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flushDirtyAnswers]);

  function updateResponse(questionId: string, value: unknown) {
    if (locked) return;
    dirtySetRef.current.add(questionId);
    setResponses((prev) => {
      const next = { ...prev, [questionId]: value };
      persistLocalCache(next);
      return next;
    });
  }

  async function handleRunCode(q: CandidateQuestion) {
    if (runningCode || locked) return;
    const resp = (responses[q.id] as { language?: CodingLanguage; code?: string } | undefined) ?? {};
    const language = resp.language ?? q.languages?.[0] ?? "python";
    const code = resp.code ?? "";
    setRunningCode(true);
    try {
      const res = await fetch(`/api/exam-attempts/${sessionId}/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-session-token": tokenRef.current,
        },
        body: JSON.stringify({ questionId: q.id, language, code }),
      });
      const data = await res.json();
      if (res.ok) {
        setRunResultByQ((prev) => ({ ...prev, [q.id]: data }));
      } else {
        setRunResultByQ((prev) => ({
          ...prev,
          [q.id]: {
            supported: false,
            reason: data?.error?.message || "Failed to execute code",
            passedCount: 0,
            totalCount: 0,
            results: [],
          },
        }));
      }
    } catch {
      setRunResultByQ((prev) => ({
        ...prev,
        [q.id]: {
          supported: false,
          reason: "Network error contacting code runner",
          passedCount: 0,
          totalCount: 0,
          results: [],
        },
      }));
    } finally {
      setRunningCode(false);
    }
  }

  const handleSubmitExam = useCallback(
    async (source: "MANUAL" | "AUTO_EXPIRATION") => {
      if (submitInFlightRef.current || !view) return;
      submitInFlightRef.current = true;
      setSubmitting(true);
      setLocked(true);

      const finalAnswers = Object.entries(responsesRef.current)
        .filter(([, resp]) => resp !== undefined && resp !== null)
        .map(([questionId, response]) => ({ questionId, response }));

      try {
        const res = await fetch(`/api/exam-attempts/${sessionId}/submit`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-session-token": tokenRef.current,
          },
          body: JSON.stringify({
            source,
            ...(finalAnswers.length > 0
              ? { answers: { answers: finalAnswers } }
              : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok || res.status === 409 || res.status === 410) {
          try {
            window.localStorage.removeItem(`${DRAFT_CACHE_PREFIX}${sessionId}`);
          } catch {
            // ignore
          }
          stopAllProctoringStreams();
          const finalStatus =
            data.status ||
            data?.error?.details?.status ||
            (source === "AUTO_EXPIRATION" ? "EXPIRED" : "SUBMITTED");
          router.replace(`/candidate/result/${sessionId}?status=${finalStatus}`);
          return;
        }
        setLocked(false);
        setSubmitting(false);
      } catch {
        setLocked(false);
        setSubmitting(false);
      } finally {
        submitInFlightRef.current = false;
      }
    },
    [router, sessionId, view]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
        <span className="text-sm">Loading exam workspace...</span>
      </div>
    );
  }

  if (authError || !view) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-6 text-center space-y-4">
          <Lock className="w-8 h-8 text-rose-400 mx-auto" />
          <h1 className="text-lg font-semibold text-white">Access Denied</h1>
          <p className="text-sm text-slate-400">{authError}</p>
          <Link
            href={`/exam/${examId}`}
            className="inline-block px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium"
          >
            Return to Exam Start
          </Link>
        </div>
      </div>
    );
  }

  const questions = view.questions;
  const activeQ = questions[currentIndex];
  const answeredCount = questions.filter((q) => {
    const r = responses[q.id] as Record<string, unknown> | undefined;
    if (!r) return false;
    if (q.type === "MCQ_SINGLE") return Boolean(r.selected);
    if (q.type === "MCQ_MULTI")
      return Array.isArray(r.selected) && r.selected.length > 0;
    if (q.type === "DESCRIPTIVE") return String(r.text ?? "").trim().length > 0;
    return String(r.code ?? "").trim().length > 0;
  }).length;

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {ready && !locked && !submitting && <ExamMonitor config={view.exam.proctoring}
        sessionId={sessionId} token={tokenRef.current} video={camVideoRef}
        save={flushDirtyAnswers} onDrop={setCameraActive} />}
      {/* Top Bar */}
      <header className="h-14 px-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-md bg-indigo-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
          <div className="truncate">
            <span className="font-semibold text-sm text-white mr-2">
              {view.exam.title}
            </span>
            <span className="text-xs text-slate-400 hidden sm:inline">
              {view.candidateName} • {answeredCount}/{questions.length} answered
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span
            data-testid="autosave-status"
            className="text-xs text-slate-400 hidden sm:inline-flex items-center gap-1"
          >
            {saveStatus === "SAVING" ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving...
              </>
            ) : saveStatus === "OFFLINE" ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                Saved locally
              </>
            ) : saveStatus === "SAVED" ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Saved
              </>
            ) : null}
          </span>

          <CountdownTimer
            expiresAtIso={view.expiresAt}
            serverNowIso={view.serverNow}
            isLocked={locked}
            onExpire={() => void handleSubmitExam("AUTO_EXPIRATION")}
          />

          <button
            type="button"
            data-testid="submit-exam-btn"
            disabled={locked || submitting}
            onClick={() => void handleSubmitExam("MANUAL")}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            Submit Exam
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Question Navigator */}
        <aside className="w-56 border-r border-slate-800 bg-slate-900/40 p-4 flex flex-col justify-between shrink-0 overflow-y-auto">
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Questions ({questions.length})
            </div>
            <div className="grid grid-cols-4 gap-2">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                const r = responses[q.id] as Record<string, unknown> | undefined;
                const done =
                  (q.type === "MCQ_SINGLE" && Boolean(r?.selected)) ||
                  (q.type === "MCQ_MULTI" &&
                    Array.isArray(r?.selected) &&
                    r.selected.length > 0) ||
                  (q.type === "DESCRIPTIVE" &&
                    String(r?.text ?? "").trim().length > 0) ||
                  (q.type === "CODING" &&
                    String(r?.code ?? "").trim().length > 0);
                return (
                  <button
                    key={q.id}
                    type="button"
                    data-testid={`q-nav-${idx}`}
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${
                      isCurrent
                        ? "bg-indigo-600 border-indigo-400 text-white"
                        : done
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {view.exam.proctoring.cameraRequired && (
            <div className="mt-4 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="px-2.5 py-1 border-b border-slate-800 text-[10px] text-slate-400 flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <Camera className="w-3 h-3 text-emerald-400" />
                  Camera
                </span>
                <span>{cameraActive ? "ON" : "OFF"}</span>
              </div>
              {!cameraActive && <button className="px-2 py-1 text-xs text-indigo-200" onClick={async()=>{
                try{
                  const stream=await requestCameraStream();
                  const video=camVideoRef.current;
                  if(!video)return;
                  video.srcObject=stream;
                  await video.play();
                  setCameraActive(true);setCameraError("");
                }catch{setCameraError("Check camera permissions and retry.")}
              }}>Reconnect camera</button>}
              {cameraError && <p className="text-xs text-amber-300">{cameraError}</p>}
              <video
                ref={camVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-24 object-cover"
              />
            </div>
          )}
        </aside>

        {/* Active Question Panel */}
        <main className="flex-1 overflow-y-auto p-6 lg:p-8 flex flex-col justify-between">
          {activeQ && (
            <div className="max-w-3xl w-full mx-auto space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-indigo-300 uppercase">
                  Question {currentIndex + 1} of {questions.length} •{" "}
                  {activeQ.type}
                </span>
                <span className="text-xs font-semibold text-emerald-400">
                  {activeQ.marks} marks
                </span>
              </div>

              <h2
                data-testid="active-question-prompt"
                className="text-base sm:text-lg font-medium text-white whitespace-pre-line leading-relaxed"
              >
                {activeQ.prompt}
              </h2>

              {/* MCQ Single */}
              {activeQ.type === "MCQ_SINGLE" && (
                <div className="space-y-2.5">
                  {activeQ.options?.map((opt, oIdx) => {
                    const current = (
                      responses[activeQ.id] as { selected?: string } | undefined
                    )?.selected;
                    const checked = current === opt.id;
                    return (
                      <label
                        key={opt.id}
                        data-testid={`mcq-option-${oIdx}`}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? "bg-indigo-600/15 border-indigo-500 text-white"
                            : "bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${activeQ.id}`}
                          disabled={locked}
                          checked={checked}
                          onChange={() =>
                            updateResponse(activeQ.id, { selected: opt.id })
                          }
                        />
                        <span className="text-sm">{opt.text}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* MCQ Multi */}
              {activeQ.type === "MCQ_MULTI" && (
                <div className="space-y-2.5">
                  {activeQ.options?.map((opt, oIdx) => {
                    const current =
                      (
                        responses[activeQ.id] as
                          | { selected?: string[] }
                          | undefined
                      )?.selected ?? [];
                    const checked = current.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        data-testid={`mcq-multi-option-${oIdx}`}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? "bg-indigo-600/15 border-indigo-500 text-white"
                            : "bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? current.filter((x) => x !== opt.id)
                              : [...current, opt.id];
                            updateResponse(activeQ.id, { selected: next });
                          }}
                        />
                        <span className="text-sm">{opt.text}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Descriptive */}
              {activeQ.type === "DESCRIPTIVE" && (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    disabled={locked}
                    data-testid="descriptive-answer-textarea"
                    value={
                      (responses[activeQ.id] as { text?: string } | undefined)
                        ?.text ?? ""
                    }
                    onChange={(e) =>
                      updateResponse(activeQ.id, { text: e.target.value })
                    }
                    placeholder="Write your answer here..."
                    className="w-full p-4 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="text-xs text-slate-400 text-right">
                    {
                      String(
                        (responses[activeQ.id] as { text?: string } | undefined)
                          ?.text ?? ""
                      )
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean).length
                    }{" "}
                    words
                    {activeQ.maxWords ? ` / ${activeQ.maxWords} max` : ""}
                  </div>
                </div>
              )}

              {/* Coding */}
              {activeQ.type === "CODING" && (
                <div className="space-y-4">
                  {activeQ.visibleTestCases &&
                    activeQ.visibleTestCases.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Sample Test Cases
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                          {activeQ.visibleTestCases.map((tc) => (
                            <div
                              key={tc.id}
                              className="p-2.5 rounded-lg bg-slate-950 border border-slate-800"
                            >
                              <div className="text-slate-400">
                                In: <span className="text-white">{tc.input}</span>
                              </div>
                              <div className="text-slate-400">
                                Out:{" "}
                                <span className="text-emerald-300">
                                  {tc.expectedOutput}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  <div className="rounded-xl border border-slate-800 overflow-hidden flex flex-col h-80">
                    <div className="h-10 px-3 bg-slate-900 flex items-center justify-between">
                      <select
                        disabled={locked}
                        value={
                          (
                            responses[activeQ.id] as
                              | { language?: CodingLanguage }
                              | undefined
                          )?.language ??
                          activeQ.languages?.[0] ??
                          "python"
                        }
                        onChange={(e) => {
                          const lang = e.target.value as CodingLanguage;
                          updateResponse(activeQ.id, {
                            language: lang,
                            code: activeQ.starterCode?.[lang] ?? "",
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                      >
                        {(activeQ.languages ?? ["python"]).map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        data-testid="run-code-btn"
                        disabled={locked || runningCode}
                        onClick={() => void handleRunCode(activeQ)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
                      >
                        {runningCode ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        {runningCode ? "Running..." : "Run Sample Tests"}
                      </button>
                    </div>

                    <CodeEditor
                      language={
                        (
                          responses[activeQ.id] as
                            | { language?: CodingLanguage }
                            | undefined
                        )?.language ??
                        activeQ.languages?.[0] ??
                        "python"
                      }
                      code={
                        (
                          responses[activeQ.id] as
                            | { code?: string }
                            | undefined
                        )?.code ?? ""
                      }
                      disabled={locked}
                      onChange={(newCode) => {
                        const lang =
                          (
                            responses[activeQ.id] as
                              | { language?: CodingLanguage }
                              | undefined
                          )?.language ??
                          activeQ.languages?.[0] ??
                          "python";
                        updateResponse(activeQ.id, {
                          language: lang,
                          code: newCode,
                        });
                      }}
                      onPasteEvaluated={() => undefined}
                    />
                  </div>

                  {/* Sandbox Execution Output */}
                  {runResultByQ[activeQ.id] && (
                    <div
                      data-testid="sandbox-results-panel"
                      className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3 text-xs"
                    >
                      {!runResultByQ[activeQ.id].supported ? (
                        <div className="text-amber-300">
                          {runResultByQ[activeQ.id].reason}
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">
                              Sample Test Results:{" "}
                              <span
                                className={
                                  runResultByQ[activeQ.id].passedCount ===
                                  runResultByQ[activeQ.id].totalCount
                                    ? "text-emerald-400"
                                    : "text-amber-300"
                                }
                              >
                                {runResultByQ[activeQ.id].passedCount} /{" "}
                                {runResultByQ[activeQ.id].totalCount} passed
                              </span>
                            </span>
                            <span className="text-slate-400">
                              Hidden tests run automatically on submit
                            </span>
                          </div>
                          <div className="space-y-2 font-mono">
                            {runResultByQ[activeQ.id].results.map((r) => (
                              <div
                                key={r.testCaseId}
                                className={`p-2.5 rounded-lg border ${
                                  r.passed
                                    ? "bg-emerald-500/10 border-emerald-500/30"
                                    : "bg-rose-500/10 border-rose-500/30"
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                                    {r.passed ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5 text-rose-400" />
                                    )}
                                    {r.testCaseId} —{" "}
                                    {r.passed
                                      ? "PASSED"
                                      : r.timedOut
                                      ? "TIMEOUT"
                                      : "FAILED"}
                                  </span>
                                  <span className="text-slate-400">
                                    {r.runtimeMs}ms
                                  </span>
                                </div>
                                {!r.passed && (
                                  <div className="space-y-0.5 text-[11px] text-slate-300">
                                    <div>
                                      Expected:{" "}
                                      <span className="text-emerald-300">
                                        {r.expectedOutput ?? ""}
                                      </span>
                                    </div>
                                    <div>
                                      Actual:{" "}
                                      <span className="text-rose-300">
                                        {r.actualOutput || "(empty)"}
                                      </span>
                                    </div>
                                    {r.stderr && (
                                      <div className="text-rose-400 whitespace-pre-wrap">
                                        Stderr: {r.stderr}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Previous / Next Navigation */}
          <div className="max-w-3xl w-full mx-auto pt-6 mt-6 border-t border-slate-800 flex items-center justify-between">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-xs font-medium"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>

            <button
              type="button"
              data-testid="next-question-btn"
              disabled={currentIndex >= questions.length - 1}
              onClick={() =>
                setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-medium text-white"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
