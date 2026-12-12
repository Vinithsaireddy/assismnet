"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Rocket,
  Copy,
  Download,
  Search,
  Edit3,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Clock,
  Eye,
} from "lucide-react";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import { ExamForm, type ExamFormValues } from "@/components/recruiter/ExamForm";
import { QuestionBuilderModal } from "@/components/recruiter/QuestionBuilderModal";
import { formatCountdown } from "@/lib/timer/deadline";
import type { ExamRecord, QuestionRecord } from "@/types/exam";
import type { AttemptRow } from "@/services/examService";

type TabKey = "questions" | "attempts" | "settings";

export default function RecruiterExamDetailPage() {
  const params = useParams<{ examId: string }>();
  const router = useRouter();
  const examId = params.examId;

  const [tab, setTab] = useState<TabKey>("questions");
  const [exam, setExam] = useState<ExamRecord | null>(null);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [attemptCount, setAttemptCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Question modal
  const [showQModal, setShowQModal] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<
    QuestionRecord | undefined
  >(undefined);

  // Attempts live table state
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [resultFilter, setResultFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<"startedAt" | "score" | "risk">(
    "startedAt"
  );
  const [order, setOrder] = useState<"desc" | "asc">("desc");

  const loadExam = useCallback(async () => {
    setLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/exams/${examId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || "Exam not found");
      setExam(data.exam);
      setQuestions(data.questions || []);
      setAttemptCount(data.attemptCount ?? 0);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to load exam");
    } finally {
      setLoading(false);
    }
  }, [examId]);

  const loadAttempts = useCallback(async () => {
    setAttemptsLoading(true);
    try {
      const sp = new URLSearchParams();
      if (search.trim()) sp.set("search", search.trim());
      if (statusFilter !== "ALL") sp.set("status", statusFilter);
      if (resultFilter !== "ALL") sp.set("result", resultFilter);
      sp.set("sortBy", sortBy);
      sp.set("order", order);
      const res = await fetch(`/api/exams/${examId}/attempts?${sp.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setAttempts(data.attempts || []);
        if(!search.trim() && statusFilter==="ALL" && resultFilter==="ALL")setAttemptCount(data.attempts.length);
      }
    } finally {
      setAttemptsLoading(false);
    }
  }, [examId, order, resultFilter, search, sortBy, statusFilter]);

  useEffect(() => {
    void loadExam();
  }, [loadExam]);

  useEffect(() => {
    if (tab === "attempts") {
      void loadAttempts();
    }
  }, [tab, loadAttempts]);

  // Refresh live in-progress time-left every 15s while viewing Attempts tab
  useEffect(() => {
    if (tab !== "attempts") return;
    const id = setInterval(() => {
      void loadAttempts();
    }, 15_000);
    return () => clearInterval(id);
  }, [tab, loadAttempts]);

  async function handlePublish() {
    setActionError(null);
    const res = await fetch(`/api/exams/${examId}/publish`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data?.error?.message || "Cannot publish exam");
      return;
    }
    await loadExam();
  }

  async function handleClone() {
    const res = await fetch(`/api/exams/${examId}/clone`, { method: "POST" });
    const data = await res.json();
    if (res.ok && data.exam?.id) {
      router.push(`/recruiter/exams/${data.exam.id}`);
    } else {
      setActionError(data.error?.message || "Could not copy exam");
    }
  }

  async function handleDeleteQuestion(qId: string) {
    setActionError(null);
    const res = await fetch(`/api/exams/${examId}/questions/${qId}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data?.error?.message || "Cannot delete question");
      return;
    }
    await loadExam();
  }

  async function handleSaveSettings(values: ExamFormValues) {
    const res = await fetch(`/api/exams/${examId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || "Update failed");
    await loadExam();
  }

  const [origin,setOrigin]=useState("");
  useEffect(()=>setOrigin(window.location.origin),[]);
  const invite=origin+"/exam/"+examId;
  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(invite);
      setActionError(null);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      (document.getElementById("candidate-invite") as HTMLInputElement)?.select();
      setActionError("Clipboard unavailable. Copy the selected invitation link manually.");
    }
  }

  const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
  const locked = exam?.status === "PUBLISHED" && attemptCount > 0;

  return (
    <RecruiterShell>
      {() => (
        <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
          <div>
            <Link
              href="/recruiter/exams"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Exams
            </Link>
          </div>

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
              <span className="text-sm text-slate-400">Loading exam...</span>
            </div>
          ) : !exam ? (
            <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
              {actionError || "Exam not found."}
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1
                      data-testid="exam-detail-title"
                      className="text-2xl font-bold text-white"
                    >
                      {exam.title}
                    </h1>
                    <span
                      data-testid="exam-status-badge"
                      className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                        exam.status === "PUBLISHED"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : exam.status === "ARCHIVED"
                          ? "bg-slate-800 text-slate-400 border-slate-700"
                          : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                      }`}
                    >
                      {exam.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    {questions.length} questions • {totalMarks} total marks •{" "}
                    {exam.durationMinutes} min • Pass:{" "}
                    {exam.passingType === "PERCENT"
                      ? `${exam.passingValue}%`
                      : `${exam.passingValue} marks`}{" "}
                    • {attemptCount} attempts
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {exam.status === "PUBLISHED" && (
                    <>
                      <button
                        type="button"
                        data-testid="copy-invite-link-btn"
                        onClick={copyInviteLink}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200"
                      >
                        {copiedLink ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedLink ? "Copied /exam Link" : "Copy Invite Link"}
                      </button>
                      <Link
                        href={`/exam/${exam.id}`}
                        target="_blank"
                        data-testid="open-candidate-link"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-indigo-300"
                      >
                        Open Candidate View
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </>
                  )}

                  {exam.status === "DRAFT" && (
                    <button
                      type="button"
                      data-testid="publish-exam-btn"
                      onClick={() => void handlePublish()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      <Rocket className="w-3.5 h-3.5" />
                      Publish Exam
                    </button>
                  )}

                  {(locked || exam.status==="ARCHIVED") && (
                    <button
                      type="button"
                      data-testid="clone-exam-btn"
                      onClick={() => void handleClone()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 text-xs font-medium"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Create editable copy
                    </button>
                  )}
                </div>
              </div>

              {exam.status==="PUBLISHED" && <section className="rounded-xl border border-indigo-500/30 bg-slate-900 p-4 space-y-2">
                <label htmlFor="candidate-invite" className="font-medium">Candidate invitation</label>
                <input id="candidate-invite" value={invite} readOnly onFocus={e=>e.target.select()} className="w-full bg-slate-950 p-2 rounded text-sm text-indigo-200"/>
                <p className="text-xs text-slate-300">Share this link or exam code <code>{examId}</code>. Candidates join without a recruiter login. View evidence under Attempts &amp; Results.</p>
                {origin && (!origin.startsWith("https:") || /localhost|127\.0\.0\.1/.test(origin)) && <p className="text-xs text-amber-300">For another device, open this deployment through a reachable HTTPS address before copying. Localhost only works on this computer.</p>}
              </section>}
              {actionError && (
                <div
                  role="alert"
                  data-testid="exam-action-error"
                  className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Tabs */}
              <div className="border-b border-slate-800 flex items-center gap-1">
                {(
                  [
                    ["questions", `Questions (${questions.length})`],
                    ["attempts", `Attempts & Results (${attemptCount})`],
                    ["settings", "Settings & Proctoring"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={`tab-${key}`}
                    onClick={() => setTab(key)}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                      tab === key
                        ? "border-indigo-500 text-white"
                        : "border-transparent text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* QUESTIONS TAB */}
              {tab === "questions" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-400">
                      {locked || exam.status==="ARCHIVED"
                        ? "This version is locked. Create an editable copy to add questions, then publish and share its new link."
                        : "Add single/multi MCQ, descriptive, or coding questions."}
                    </p>
                    {!locked && exam.status !== "ARCHIVED" && (
                      <button
                        type="button"
                        data-testid="add-question-btn"
                        onClick={() => {
                          setEditingQuestion(undefined);
                          setShowQModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                      >
                        <Plus className="w-4 h-4" />
                        Add Question
                      </button>
                    )}
                  </div>

                  {questions.length === 0 ? (
                    <div className="py-12 text-center bg-slate-900/40 border border-slate-800 rounded-xl text-xs text-slate-400">
                      No questions yet. Add at least one question before
                      publishing.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {questions.map((q, idx) => (
                        <div
                          key={q.id}
                          data-testid={`question-row-${idx}`}
                          className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 flex items-start justify-between gap-4"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono text-slate-500">
                                Q{idx + 1}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono text-[11px]">
                                {q.type}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px]">
                                {q.difficulty}
                              </span>
                              <span className="font-semibold text-emerald-400">
                                {q.marks} marks
                              </span>
                            </div>
                            <p className="text-sm text-slate-100 whitespace-pre-line">
                              {q.prompt}
                            </p>
                          </div>

                          {!locked && exam.status !== "ARCHIVED" && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestion(q);
                                  setShowQModal(true);
                                }}
                                className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteQuestion(q.id)}
                                className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ATTEMPTS TAB */}
              {tab === "attempts" && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        data-testid="attempts-search-input"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search candidate name or email..."
                        className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                      />
                    </div>

                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="IN_PROGRESS">In-Progress</option>
                      <option value="SUBMITTED">Submitted</option>
                      <option value="EXPIRED">Expired</option>
                    </select>

                    <select
                      value={resultFilter}
                      onChange={(e) => setResultFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="ALL">All Results</option>
                      <option value="PASS">Pass</option>
                      <option value="FAIL">Fail</option>
                      <option value="PENDING">Pending Grade</option>
                    </select>

                    <select
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(
                          e.target.value as "startedAt" | "score" | "risk"
                        )
                      }
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="startedAt">Sort: Started</option>
                      <option value="score">Sort: Score</option>
                      <option value="risk">Sort: Risk</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setOrder((o) => (o === "desc" ? "asc" : "desc"))
                      }
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      {order === "desc" ? "Desc" : "Asc"}
                    </button>

                    <a
                      href={`/api/exams/${examId}/export`}
                      data-testid="export-csv-btn"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </a>
                  </div>

                  {attemptsLoading ? (
                    <div className="py-12 flex justify-center">
                      <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                    </div>
                  ) : attempts.length === 0 ? (
                    <div className="py-12 text-center bg-slate-900/40 border border-slate-800 rounded-xl text-xs text-slate-400">
                      No matching candidate attempts yet.
                    </div>
                  ) : (
                    <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 uppercase tracking-wider text-[11px]">
                            <th className="py-3 px-4">Candidate</th>
                            <th className="py-3 px-4">Status / Time Left</th>
                            <th className="py-3 px-4">Score</th>
                            <th className="py-3 px-4">Result</th>
                            <th className="py-3 px-4">Risk</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {attempts.map((a) => (
                            <tr
                              key={a.sessionId}
                              data-testid={`attempt-row-${a.sessionId}`}
                              className="hover:bg-slate-800/40"
                            >
                              <td className="py-3 px-4">
                                <div className="font-medium text-white">
                                  {a.candidateName}
                                </div>
                                <div className="text-slate-400">
                                  {a.candidateEmail}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-200">
                                  {a.status}
                                </div>
                                {a.timeLeftSeconds !== null && (
                                  <div className="text-indigo-300 font-mono inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatCountdown(a.timeLeftSeconds)} left
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-200">
                                {a.totalScore !== null && a.maxScore !== null
                                  ? `${a.totalScore}/${a.maxScore} (${a.percent}%)`
                                  : "—"}
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                    a.result === "PASS"
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : a.result === "FAIL"
                                      ? "bg-rose-500/15 text-rose-300"
                                      : a.result === "PENDING"
                                      ? "bg-amber-500/15 text-amber-300"
                                      : "bg-indigo-500/15 text-indigo-300"
                                  }`}
                                >
                                  {a.result}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                    a.isHighRiskAlert
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-slate-800 text-slate-300"
                                  }`}
                                >
                                  {a.riskLevel} ({a.riskScore})
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right space-x-2">
                                <Link href={`/recruiter/evidence/${a.sessionId}`} data-testid={`inspect-evidence-${a.sessionId}`} className="inline-block py-2 text-indigo-300 underline">Inspect Proctoring Evidence</Link>
                                <Link
                                  href={`/recruiter/attempts/${a.sessionId}`}
                                  data-testid={`grade-attempt-${a.sessionId}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Grade & Inspect · {a.evidenceCount} events
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* SETTINGS TAB */}
              {tab === "settings" && (
                <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800">
                  <ExamForm
                    initial={exam}
                    lockedNotice={locked}
                    submitLabel="Save Exam Settings"
                    onSubmit={handleSaveSettings}
                  />
                </div>
              )}
            </>
          )}

          {showQModal && (
            <QuestionBuilderModal
              examId={examId}
              initial={editingQuestion}
              onClose={() => setShowQModal(false)}
              onSaved={loadExam}
            />
          )}
        </div>
      )}
    </RecruiterShell>
  );
}
