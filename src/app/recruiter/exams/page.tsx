"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Copy,
  Trash2,
  ArrowRight,
  Clock,
  FileQuestion,
  Users,
  Loader2,
  X,
} from "lucide-react";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import { ExamForm, type ExamFormValues } from "@/components/recruiter/ExamForm";
import type { ExamRecord } from "@/types/exam";

interface ExamListRow extends ExamRecord {
  questionCount: number;
  attemptCount: number;
}

export default function RecruiterExamsPage() {
  const router = useRouter();
  const [exams, setExams] = useState<ExamListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const loadExams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/exams");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || "Failed to load exams");
      setExams(data.exams || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load exams");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  async function handleCreateExam(values: ExamFormValues) {
    const res = await fetch("/api/exams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message || "Unable to create exam");
    }
    setShowCreate(false);
    router.push(`/recruiter/exams/${data.exam.id}`);
  }

  async function handleClone(examId: string) {
    const res = await fetch(`/api/exams/${examId}/clone`, { method: "POST" });
    if (res.ok) {
      await loadExams();
    }
  }

  async function handleDelete(examId: string) {
    const res = await fetch(`/api/exams/${examId}`, { method: "DELETE" });
    if (res.ok) {
      await loadExams();
    }
  }

  function statusBadge(status: ExamRecord["status"]) {
    if (status === "PUBLISHED") {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          PUBLISHED
        </span>
      );
    }
    if (status === "ARCHIVED") {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700">
          ARCHIVED
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
        DRAFT
      </span>
    );
  }

  return (
    <RecruiterShell>
      {() => (
        <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1
                data-testid="recruiter-exams-heading"
                className="text-2xl font-bold text-white"
              >
                Exam Management
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                Author assessments, configure proctoring rules, publish invite
                links, and monitor candidate attempts.
              </p>
            </div>
            <button
              type="button"
              data-testid="open-create-exam-btn"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors self-start"
            >
              <Plus className="w-4 h-4" />
              New Exam
            </button>
          </div>

          {error && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 bg-slate-900/40 border border-slate-800 rounded-xl">
              <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
              <span className="text-sm text-slate-400">Loading exams...</span>
            </div>
          ) : exams.length === 0 ? (
            <div
              data-testid="exams-empty-state"
              className="py-16 px-6 text-center bg-slate-900/40 border border-slate-800 rounded-xl space-y-3"
            >
              <FileQuestion className="w-10 h-10 text-slate-600 mx-auto" />
              <h2 className="text-base font-semibold text-slate-200">
                No Exams Created Yet
              </h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Create your first exam to add MCQ, descriptive, or coding
                questions and invite candidates.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {exams.map((exam) => (
                <div
                  key={exam.id}
                  data-testid={`exam-card-${exam.id}`}
                  className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-slate-700 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href={`/recruiter/exams/${exam.id}`}
                        className="text-base font-semibold text-white hover:text-indigo-300 transition-colors truncate"
                      >
                        {exam.title}
                      </Link>
                      {statusBadge(exam.status)}
                      <span className="text-[11px] font-mono text-slate-500">
                        v{exam.version}
                      </span>
                    </div>
                    {exam.description && (
                      <p className="text-xs text-slate-400 line-clamp-1">
                        {exam.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 pt-1">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-indigo-400" />
                        {exam.durationMinutes} min
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <FileQuestion className="w-3.5 h-3.5 text-emerald-400" />
                        {exam.questionCount} questions
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-amber-400" />
                        {exam.attemptCount} attempts
                      </span>
                      <span>
                        Pass:{" "}
                        {exam.passingType === "PERCENT"
                          ? `${exam.passingValue}%`
                          : `${exam.passingValue} marks`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      title="Clone to new draft version"
                      onClick={() => void handleClone(exam.id)}
                      className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    {exam.status !== "ARCHIVED" && (
                      <button
                        type="button"
                        title={
                          exam.attemptCount > 0
                            ? "Archive exam"
                            : "Delete draft exam"
                        }
                        onClick={() => void handleDelete(exam.id)}
                        className="p-2 rounded-lg bg-slate-950 hover:bg-rose-500/15 border border-slate-800 text-slate-400 hover:text-rose-300 text-xs"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <Link
                      href={`/recruiter/exams/${exam.id}`}
                      data-testid={`open-exam-${exam.id}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 text-xs font-medium transition-colors"
                    >
                      Manage
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Create Exam Modal */}
          {showCreate && (
            <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
              <div className="max-w-3xl w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl my-8 max-h-[90vh] overflow-y-auto space-y-5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h2 className="text-lg font-bold text-white">
                    Create New Exam
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <ExamForm
                  submitLabel="Create Draft Exam"
                  onCancel={() => setShowCreate(false)}
                  onSubmit={handleCreateExam}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </RecruiterShell>
  );
}
