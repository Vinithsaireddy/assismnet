"use client";

import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  ShieldCheck,
  Home,
  FileCode2,
} from "lucide-react";
import { loadSessionCredentials } from "@/lib/telemetry/storage";
import type { SessionStatus } from "@/types/assessment";

export default function CandidateSubmissionResultClient() {
  const params = useParams<{ sessionId: string }>();
  const searchParams = useSearchParams();
  const sessionId = params.sessionId;
  const queryStatus =
    (searchParams.get("status") as SessionStatus) || "SUBMITTED";

  const [verifiedStatus, setVerifiedStatus] =
    useState<SessionStatus>(queryStatus);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [language, setLanguage] = useState<string | null>(null);

  // Lock browser back button on result page so candidate cannot navigate back into a finished exam
  useEffect(() => {
    window.history.pushState(
      { proctorResultLocked: true },
      "",
      window.location.href
    );
    const handlePopState = () => {
      window.history.pushState(
        { proctorResultLocked: true },
        "",
        window.location.href
      );
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const creds = loadSessionCredentials(sessionId);
    if (!creds?.sessionToken) return;

    const headers = { "x-session-token": creds.sessionToken };
    fetch(`/api/sessions/${sessionId}`, { headers })
      .then((res) => res.status === 404
        ? fetch(`/api/exam-attempts/${sessionId}`, { headers })
        : res)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setVerifiedStatus(data.status);
          setSubmittedAt(data.submittedAt);
          setLanguage(data.language);
        }
      })
      .catch(() => undefined);
  }, [sessionId]);

  const isExpired = verifiedStatus === "EXPIRED";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            <span className="font-semibold text-sm text-white">
              SentinelEval
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-slate-900/80 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl space-y-6">
          <div
            className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center border ${
              isExpired
                ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
            }`}
          >
            {isExpired ? (
              <Clock className="w-8 h-8" />
            ) : (
              <CheckCircle2 className="w-8 h-8" />
            )}
          </div>

          <div className="space-y-2">
            <h1
              data-testid="result-heading"
              className="text-2xl font-bold text-white"
            >
              {isExpired
                ? "Assessment Time Expired & Finalized"
                : "Assessment Submitted Successfully"}
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              {isExpired
                ? "Your 15-minute assessment window reached zero. The workspace was locked and your latest available code and integrity records were preserved."
                : "Your solution and session telemetry have been securely recorded for engineering review. Your workspace is now permanently locked."}
            </p>
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 text-left space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Session Reference</span>
              <span
                data-testid="result-session-id"
                className="font-mono text-slate-200"
              >
                {sessionId}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-400">Authoritative Status</span>
              <span
                data-testid="result-status-badge"
                className={`px-2 py-0.5 rounded font-medium ${
                  isExpired
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {verifiedStatus}
              </span>
            </div>

            {language && (
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Submitted Language</span>
                <span className="font-mono uppercase text-indigo-300 flex items-center gap-1">
                  <FileCode2 className="w-3.5 h-3.5" />
                  {language}
                </span>
              </div>
            )}

            {submittedAt && (
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Server Finalized At</span>
                <span className="text-slate-200">
                  {new Date(submittedAt).toLocaleString()}
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors"
            >
              <Home className="w-4 h-4" />
              Return to Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
