"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Search,
  Filter,
  ArrowUpDown,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Eye,
  Users,
  RefreshCw,
  ShieldAlert,
  Camera,
} from "lucide-react";
import { ReviewerLoginGate } from "@/components/reviewer/ReviewerLoginGate";
import { ReviewerShell } from "@/components/reviewer/ReviewerShell";
import type {
  ReviewerSessionSummary,
  RiskLevel,
  SessionStatus,
} from "@/types/assessment";

export default function ReviewerSessionsRosterPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<ReviewerSessionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [riskFilter, setRiskFilter] = useState<string>("ALL");
  const [onlyHighRisk, setOnlyHighRisk] = useState<boolean>(false);
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  const fetchRoster = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (riskFilter !== "ALL") params.set("risk", riskFilter);
      if (onlyHighRisk) params.set("highRisk", "true");
      params.set("sort", sortOrder);

      const res = await fetch(`/api/reviewer/sessions?${params.toString()}`);
      if (res.status === 401) {
        setIsAuthenticated(false);
        setIsLoading(false);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error?.message || "Failed to retrieve candidate roster"
        );
      }

      setIsAuthenticated(true);
      setSessions(data.sessions || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unexpected error loading candidate roster"
      );
    } finally {
      setIsLoading(false);
    }
  }, [onlyHighRisk, riskFilter, searchQuery, sortOrder, statusFilter]);

  useEffect(() => {
    const debounce = setTimeout(() => {
      void fetchRoster();
    }, 150);
    return () => clearTimeout(debounce);
  }, [fetchRoster]);

  async function handleLogout() {
    await fetch("/api/reviewer/auth", { method: "DELETE" });
    setIsAuthenticated(false);
    setSessions([]);
  }

  if (isAuthenticated === false) {
    return <ReviewerLoginGate onAuthenticated={() => void fetchRoster()} />;
  }

  const totalSessions = sessions.length;
  const submittedCount = sessions.filter((s) => s.status === "SUBMITTED").length;
  const highRiskCandidates = sessions.filter((s) => s.isHighRiskAlert);
  const totalEvidenceFiles = sessions.reduce(
    (sum, s) => sum + (s.evidenceCount ?? 0),
    0
  );

  function renderStatusBadge(status: SessionStatus) {
    if (status === "SUBMITTED") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3" />
          Submitted
        </span>
      );
    }
    if (status === "EXPIRED") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <Clock className="w-3 h-3" />
          Expired
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
        In-Progress
      </span>
    );
  }

  function renderRiskBadge(level: RiskLevel, score: number) {
    if (level === "CRITICAL") {
      return (
        <span
          data-testid="risk-badge-CRITICAL"
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40"
        >
          <ShieldAlert className="w-3 h-3" />
          CRITICAL ({score})
        </span>
      );
    }
    if (level === "HIGH") {
      return (
        <span
          data-testid="risk-badge-HIGH"
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40"
        >
          <AlertTriangle className="w-3 h-3" />
          HIGH ({score})
        </span>
      );
    }
    if (level === "MODERATE") {
      return (
        <span
          data-testid="risk-badge-MODERATE"
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30"
        >
          MODERATE ({score})
        </span>
      );
    }
    return (
      <span
        data-testid="risk-badge-LOW"
        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
      >
        LOW ({score})
      </span>
    );
  }

  return (
    <ReviewerShell onLogout={handleLogout}>
      <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1
              data-testid="reviewer-roster-heading"
              className="text-2xl font-bold text-white"
            >
              Assessor Evidence & Candidate Roster
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Monitor candidate sessions, prioritize high-risk suspicious
              activity alerts, and review captured snapshots & screen
              recordings.
            </p>
            <Link className="inline-block mt-3 text-sm text-indigo-300 hover:underline" href="/recruiter/exams">
              Manage exams and add questions (recruiter or admin sign-in)
            </Link>
          </div>
          <button
            type="button"
            onClick={() => void fetchRoster()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Roster
          </button>
        </div>

        {/* High-Risk Alert Banner for Repeated Suspicious Activities */}
        {highRiskCandidates.length > 0 && (
          <div
            data-testid="high-risk-alert-banner"
            className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-500/20 border border-rose-500/30 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-rose-200">
                  Risk Alert: {highRiskCandidates.length} Candidate(s) Flagged
                  for Repeated Suspicious Activity
                </div>
                <p className="text-xs text-rose-200/80">
                  Immediate evidence review recommended for:{" "}
                  {highRiskCandidates
                    .slice(0, 3)
                    .map((c) => `${c.candidateName} (${c.riskLevel})`)
                    .join(", ")}
                  {highRiskCandidates.length > 3
                    ? ` +${highRiskCandidates.length - 3} more`
                    : ""}
                  .
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="toggle-high-risk-only-btn"
              onClick={() => setOnlyHighRisk((prev) => !prev)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
                onlyHighRisk
                  ? "bg-rose-600 text-white border-rose-500"
                  : "bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border-rose-500/40"
              }`}
            >
              {onlyHighRisk ? "Showing High-Risk Only ✓" : "Filter High-Risk Alerts"}
            </button>
          </div>
        )}

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400 font-medium">
              Matching Attempts
            </div>
            <div className="text-2xl font-bold text-white mt-1">
              {totalSessions}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400 font-medium">
              Completed Submissions
            </div>
            <div className="text-2xl font-bold text-emerald-400 mt-1">
              {submittedCount}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400 font-medium">
              High / Critical Risk Alerts
            </div>
            <div
              data-testid="kpi-high-risk-count"
              className="text-2xl font-bold text-rose-400 mt-1"
            >
              {highRiskCandidates.length}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400 font-medium">
              Captured Evidence Files
            </div>
            <div
              data-testid="kpi-evidence-count"
              className="text-2xl font-bold text-indigo-400 mt-1"
            >
              {totalEvidenceFiles}
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-testid="roster-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by candidate name, email, or session ID..."
              className="w-full pl-10 pr-4 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                data-testid="roster-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Statuses</option>
                <option value="IN_PROGRESS">In-Progress</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="EXPIRED">Expired</option>
              </select>
            </div>

            <select
              data-testid="roster-risk-filter"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Risk Levels</option>
              <option value="CRITICAL">Critical Risk</option>
              <option value="HIGH">High Risk</option>
              <option value="MODERATE">Moderate Risk</option>
              <option value="LOW">Low Risk</option>
            </select>

            <button
              type="button"
              data-testid="roster-sort-btn"
              onClick={() =>
                setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-indigo-400" />
              {sortOrder === "desc" ? "Newest First" : "Oldest First"}
            </button>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {error}
          </div>
        )}

        {/* Loading / Empty / Data Table */}
        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 bg-slate-900/40 border border-slate-800 rounded-xl">
            <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            <span className="text-sm text-slate-400">
              Loading candidate sessions & risk alerts...
            </span>
          </div>
        ) : sessions.length === 0 ? (
          <div
            data-testid="roster-empty-state"
            className="py-16 px-6 text-center bg-slate-900/40 border border-slate-800 rounded-xl space-y-3"
          >
            <Users className="w-10 h-10 text-slate-600 mx-auto" />
            <h2 className="text-base font-semibold text-slate-200">
              No Candidate Sessions Found
            </h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              No assessment attempts match your current search or filter
              criteria.
            </p>
          </div>
        ) : (
          <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden shadow-lg">
            <div className="overflow-x-auto">
              <table
                data-testid="roster-table"
                className="w-full text-left border-collapse"
              >
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3.5 px-4">Candidate</th>
                    <th className="py-3.5 px-4">Risk Alert</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-center">Evidence</th>
                    <th className="py-3.5 px-4 text-center">Flags</th>
                    <th className="py-3.5 px-4">Started / Submitted</th>
                    <th className="py-3.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-sm">
                  {sessions.map((s) => (
                    <tr
                      key={s.sessionId}
                      data-testid={`roster-row-${s.sessionId}`}
                      className={`transition-colors ${
                        s.isHighRiskAlert
                          ? "bg-rose-950/20 hover:bg-rose-900/25"
                          : "hover:bg-slate-800/40"
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-white flex items-center gap-2">
                          <span>{s.candidateName}</span>
                          {s.isHighRiskAlert && (
                            <span
                              title="Repeated suspicious activity alert"
                              className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"
                            />
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          {s.candidateEmail}
                        </div>
                        {s.riskReasons.length > 0 && (
                          <div className="text-[11px] text-rose-300/90 mt-1">
                            {s.riskReasons.slice(0, 2).join(" • ")}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {renderRiskBadge(s.riskLevel, s.riskScore)}
                      </td>
                      <td className="py-3.5 px-4">
                        {renderStatusBadge(s.status)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {s.evidenceCount > 0 ? (
                          <span
                            data-testid={`roster-evidence-count-${s.sessionId}`}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"
                          >
                            <Camera className="w-3 h-3" />
                            {s.evidenceCount}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {s.flaggedEventCount > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            {s.flaggedEventCount}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-300">
                        <div>
                          Start: {new Date(s.startedAt).toLocaleTimeString()}
                        </div>
                        <div className="text-slate-500">
                          {s.submittedAt
                            ? `Sub: ${new Date(
                                s.submittedAt
                              ).toLocaleTimeString()}`
                            : "Not submitted"}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Link
                          href={`/reviewer/sessions/${s.sessionId}`}
                          data-testid={`view-details-${s.sessionId}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-medium transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Review Evidence
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </ReviewerShell>
  );
}
