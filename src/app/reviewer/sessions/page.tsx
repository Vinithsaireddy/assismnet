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
} from "lucide-react";
import { ReviewerLoginGate } from "@/components/reviewer/ReviewerLoginGate";
import { ReviewerShell } from "@/components/reviewer/ReviewerShell";
import type { ReviewerSessionSummary, SessionStatus } from "@/types/assessment";

export default function ReviewerSessionsRosterPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<ReviewerSessionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  const fetchRoster = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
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
  }, [searchQuery, sortOrder, statusFilter]);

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
  const flaggedSessionsCount = sessions.filter(
    (s) => s.flaggedEventCount > 0
  ).length;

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
              Candidate Assessment Roster
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Monitor active sessions, inspect code submissions, and review
              proctoring integrity indicators.
            </p>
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

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              Attempts with Review Flags
            </div>
            <div className="text-2xl font-bold text-amber-400 mt-1">
              {flaggedSessionsCount}
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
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

          <div className="flex items-center gap-3">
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
              Loading candidate sessions...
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
              criteria. Start a candidate session or clear your filters.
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
                    <th className="py-3.5 px-4">Session ID</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Language</th>
                    <th className="py-3.5 px-4">Started / Submitted</th>
                    <th className="py-3.5 px-4 text-center">Telemetry</th>
                    <th className="py-3.5 px-4 text-center">Review Flags</th>
                    <th className="py-3.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-sm">
                  {sessions.map((s) => (
                    <tr
                      key={s.sessionId}
                      data-testid={`roster-row-${s.sessionId}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-white">
                          {s.candidateName}
                        </div>
                        <div className="text-xs text-slate-400">
                          {s.candidateEmail}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-400">
                        {s.sessionId.slice(0, 8)}...
                      </td>
                      <td className="py-3.5 px-4">
                        {renderStatusBadge(s.status)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs uppercase text-indigo-300">
                        {s.language}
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
                      <td className="py-3.5 px-4 text-center font-mono text-xs text-slate-300">
                        {s.totalIntegrityEvents}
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
                      <td className="py-3.5 px-4 text-right">
                        <Link
                          href={`/reviewer/sessions/${s.sessionId}`}
                          data-testid={`view-details-${s.sessionId}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-medium transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Audit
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
