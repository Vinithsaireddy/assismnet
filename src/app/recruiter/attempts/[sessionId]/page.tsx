"use client";

import { ExamEvidence } from "@/components/recruiter/ExamEvidence";
import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  Loader2,
  Save,
  ShieldAlert,
} from "lucide-react";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import type { AttemptRow } from "@/services/examService";
import type {
  AnswerRecord,
  AuditLogRecord,
  DescriptiveConfig,
  McqMultiConfig,
  McqSingleConfig,
  QuestionRecord,
} from "@/types/exam";

interface AttemptDetailPayload {
  attempt: AttemptRow;
  exam: {
    id: string;
    title: string;
    passingType: "PERCENT" | "MARKS";
    passingValue: number;
    negativeMarking: boolean;
  };
  cameraCheck: {
    brightness?: number | null;
    contrast?: number | null;
    faceCheck?: string;
    capturedAt?: string;
  } | null;
  result: {
    totalScore: number;
    maxScore: number;
    percent: number;
    pendingCount: number;
    gradingStatus: "GRADED" | "PENDING_REVIEW";
    passed: boolean | null;
  };
  questions: Array<QuestionRecord & { answer: AnswerRecord | null }>;
  audit: AuditLogRecord[];
}

export default function RecruiterAttemptDetailPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const [detail, setDetail] = useState<AttemptDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-question manual grading inputs
  const [marksDraft, setMarksDraft] = useState<Record<string, string>>({});
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [savingQid, setSavingQid] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/attempts/${sessionId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || "Attempt not found");
      const loaded = data as AttemptDetailPayload;
      setDetail(loaded);

      const m: Record<string, string> = {};
      const n: Record<string, string> = {};
      for (const q of loaded.questions) {
        if (q.answer?.awardedMarks !== null && q.answer?.awardedMarks !== undefined) {
          m[q.id] = String(q.answer.awardedMarks);
        }
        if (q.answer?.gradingNote) {
          n[q.id] = q.answer.gradingNote;
        }
      }
      setMarksDraft(m);
      setNotesDraft(n);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load attempt");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleSaveGrade(qId: string) {
    setGradeError(null);
    const val = Number(marksDraft[qId]);
    if (!Number.isFinite(val)) {
      setGradeError("Please enter a valid numeric mark.");
      return;
    }

    setSavingQid(qId);
    try {
      const res = await fetch(`/api/attempts/${sessionId}/grade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: qId,
          awardedMarks: val,
          note: notesDraft[qId] ?? "",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || "Failed to grade");
      await loadDetail();
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : "Grading error");
    } finally {
      setSavingQid(null);
    }
  }

  function renderCandidateResponse(
    q: QuestionRecord & { answer: AnswerRecord | null }
  ) {
    const resp = q.answer?.response;
    if (!resp) {
      return <span className="text-slate-500 italic">No answer submitted.</span>;
    }
    if (q.type === "MCQ_SINGLE" || q.type === "MCQ_MULTI") {
      const cfg = q.config as McqSingleConfig | McqMultiConfig;
      const sel = (resp as { selected?: string | string[] | null }).selected;
      const selectedList = Array.isArray(sel) ? sel : sel ? [sel] : [];
      return (
        <div className="space-y-1.5 text-xs">
          {cfg.options.map((opt) => {
            const picked = selectedList.includes(opt.id);
            return (
              <div
                key={opt.id}
                className={`px-3 py-1.5 rounded-lg border flex items-center justify-between ${
                  picked && opt.isCorrect
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                    : picked && !opt.isCorrect
                    ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                    : opt.isCorrect
                    ? "bg-slate-900 border-emerald-500/30 text-emerald-300"
                    : "bg-slate-950 border-slate-800 text-slate-400"
                }`}
              >
                <span>{opt.text}</span>
                <span className="font-mono text-[11px]">
                  {picked ? "Selected" : ""}
                  {picked && opt.isCorrect ? " • " : ""}
                  {opt.isCorrect ? "Correct Key" : ""}
                </span>
              </div>
            );
          })}
        </div>
      );
    }
    if (q.type === "DESCRIPTIVE") {
      const text = (resp as { text?: string }).text ?? "";
      return (
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap">
          {text || <span className="text-slate-500 italic">Empty response</span>}
        </div>
      );
    }
    const coding = resp as { language?: string; code?: string };
    return (
      <div className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
        <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-[11px] font-mono text-indigo-300 uppercase">
          {coding.language ?? "python"}
        </div>
        <pre className="p-3 text-xs font-mono text-slate-200 overflow-x-auto">
          {coding.code ?? ""}
        </pre>
      </div>
    );
  }

  return (
    <RecruiterShell>
      {() => (
        <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
          {loading ? (
            <div className="py-20 flex justify-center">
              <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            </div>
          ) : error || !detail ? (
            <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
              {error || "Attempt not found."}
            </div>
          ) : (
            <>
              <div>
                <Link
                  href={`/recruiter/exams/${detail.exam.id}`}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to {detail.exam.title}
                </Link>
              </div>

              {/* Candidate + Result Summary Header */}
              <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1
                      data-testid="attempt-candidate-name"
                      className="text-2xl font-bold text-white"
                    >
                      {detail.attempt.candidateName}
                    </h1>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-200">
                      {detail.attempt.status}
                    </span>
                    <span
                      data-testid="attempt-final-result"
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        detail.result.passed === true
                          ? "bg-emerald-500/20 text-emerald-300"
                          : detail.result.passed === false
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {detail.result.passed === true
                        ? "PASS"
                        : detail.result.passed === false
                        ? "FAIL"
                        : "PENDING REVIEW"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    {detail.attempt.candidateEmail} • Score:{" "}
                    <strong
                      data-testid="attempt-score-summary"
                      className="text-white"
                    >
                      {detail.result.totalScore} / {detail.result.maxScore} (
                      {detail.result.percent}%)
                    </strong>{" "}
                    • Passing:{" "}
                    {detail.exam.passingType === "PERCENT"
                      ? `${detail.exam.passingValue}%`
                      : `${detail.exam.passingValue} marks`}
                  </p>
                  {detail.cameraCheck && (
                    <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-emerald-400" />
                      Pre-Exam Camera Check:{" "}
                      <span className="text-slate-200">
                        {detail.cameraCheck.faceCheck}
                      </span>
                      {detail.cameraCheck.brightness !== null &&
                        detail.cameraCheck.brightness !== undefined && (
                          <span>
                            (brightness{" "}
                            {Math.round(detail.cameraCheck.brightness)},
                            contrast{" "}
                            {Math.round(detail.cameraCheck.contrast ?? 0)})
                          </span>
                        )}
                    </p>
                  )}
                </div>

                <Link
                  href={`/recruiter/evidence/${sessionId}`}
                  data-testid="open-proctoring-evidence-link"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 text-xs font-medium self-start"
                >
                  <Eye className="w-4 h-4" />
                  Inspect Proctoring Evidence
                </Link>
              </div>

              {gradeError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                  {gradeError}
                </div>
              )}

              <ExamEvidence sessionId={sessionId} active={detail.attempt.status==="IN_PROGRESS"}/>
              {/* Question-by-question answers & manual grading */}
              <div className="space-y-4">
                {detail.questions.map((q, idx) => {
                  const canManualGrade =
                    detail.attempt.status !== "IN_PROGRESS" &&
                    (q.type === "DESCRIPTIVE" || q.type === "CODING");
                  return (
                    <div
                      key={q.id}
                      data-testid={`review-question-${idx}`}
                      className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-slate-400">
                            Q{idx + 1}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono">
                            {q.type}
                          </span>
                          <span className="text-slate-400">
                            Max {q.marks} marks
                          </span>
                        </div>
                        <div className="text-xs font-mono">
                          <span className="text-slate-400 mr-2">
                            {q.answer?.gradeState ?? "UNANSWERED"}
                          </span>
                          <span className="font-semibold text-white">
                            {q.answer?.awardedMarks ?? "—"} / {q.marks}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm text-white whitespace-pre-line">
                        {q.prompt}
                      </p>

                      {q.type === "DESCRIPTIVE" &&
                        (q.config as DescriptiveConfig).rubric && (
                          <div className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                            <strong>Rubric:</strong>{" "}
                            {(q.config as DescriptiveConfig).rubric}
                          </div>
                        )}

                      {renderCandidateResponse(q)}

                      {q.explanation && (
                        <div className="text-xs text-slate-400">
                          <strong>Explanation:</strong> {q.explanation}
                        </div>
                      )}

                      {canManualGrade && (
                        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-3">
                          <label className="text-xs text-slate-300 flex items-center gap-2">
                            <span>Awarded marks:</span>
                            <input
                              type="number"
                              min={0}
                              max={q.marks}
                              step={0.5}
                              data-testid={`grade-marks-${q.id}`}
                              value={marksDraft[q.id] ?? ""}
                              onChange={(e) =>
                                setMarksDraft({
                                  ...marksDraft,
                                  [q.id]: e.target.value,
                                })
                              }
                              className="w-24 px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                            />
                          </label>
                          <input
                            type="text"
                            data-testid={`grade-note-${q.id}`}
                            value={notesDraft[q.id] ?? ""}
                            onChange={(e) =>
                              setNotesDraft({
                                ...notesDraft,
                                [q.id]: e.target.value,
                              })
                            }
                            placeholder="Grading feedback / justification..."
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                          />
                          <button
                            type="button"
                            data-testid={`grade-save-${q.id}`}
                            disabled={savingQid === q.id}
                            onClick={() => void handleSaveGrade(q.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
                          >
                            {savingQid === q.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            Save Grade
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Reviewer Action Audit Trail */}
              <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-indigo-400" />
                  Audit Log for Attempt ({detail.audit.length})
                </h2>
                {detail.audit.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No reviewer actions recorded on this attempt yet.
                  </p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {detail.audit.map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="font-mono text-indigo-300">
                            {a.action}
                          </span>
                          <span className="text-slate-400">
                            {JSON.stringify(a.details)}
                          </span>
                        </div>
                        <span className="text-slate-500 font-mono">
                          {new Date(a.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </RecruiterShell>
  );
}
