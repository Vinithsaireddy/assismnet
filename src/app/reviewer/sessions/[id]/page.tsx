"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  Eye,
  ClipboardPaste,
  Camera,
  FileCode2,
  Loader2,
  ShieldAlert,
  Info,
} from "lucide-react";
import { ReviewerLoginGate } from "@/components/reviewer/ReviewerLoginGate";
import { ReviewerShell } from "@/components/reviewer/ReviewerShell";
import type {
  ParsedIntegrityEvent,
  ReviewerSessionDetail,
} from "@/types/assessment";

export default function ReviewerSessionAuditDetailPage() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<ReviewerSessionDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/reviewer/sessions/${sessionId}`);
      if (res.status === 401) {
        setIsAuthenticated(false);
        setIsLoading(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || "Failed to load session audit");
      }
      setIsAuthenticated(true);
      setDetail(data as ReviewerSessionDetail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load session audit"
      );
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  async function handleLogout() {
    await fetch("/api/reviewer/auth", { method: "DELETE" });
    setIsAuthenticated(false);
    setDetail(null);
  }

  if (isAuthenticated === false) {
    return <ReviewerLoginGate onAuthenticated={() => void fetchDetail()} />;
  }

  function renderEventBadge(ev: ParsedIntegrityEvent) {
    if (ev.isCorrupt) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
          <ShieldAlert className="w-3.5 h-3.5" />
          Corrupt / Malformed Event ({ev.eventType})
        </span>
      );
    }

    switch (ev.eventType) {
      case "integrity_blur":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <EyeOff className="w-3.5 h-3.5" />
            Tab / Window Focus Lost
          </span>
        );
      case "integrity_focus":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <Eye className="w-3.5 h-3.5" />
            Workspace Focus Regained
          </span>
        );
      case "clipboard_paste":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-purple-500/15 text-purple-300 border border-purple-500/30">
            <ClipboardPaste className="w-3.5 h-3.5" />
            Clipboard Paste Detected
          </span>
        );
      case "snapshot":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Camera className="w-3.5 h-3.5" />
            Visual Snapshot Heartbeat
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-800 text-slate-300">
            {ev.eventType}
          </span>
        );
    }
  }

  return (
    <ReviewerShell onLogout={handleLogout}>
      <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
        <div>
          <Link
            href="/reviewer/sessions"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Candidate Roster
          </Link>
        </div>

        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 bg-slate-900/40 border border-slate-800 rounded-xl">
            <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            <span className="text-sm text-slate-400">
              Loading full assessment audit record...
            </span>
          </div>
        ) : error || !detail ? (
          <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {error || "Session audit not found."}
          </div>
        ) : (
          <>
            {/* Top Candidate Metadata Header */}
            <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h1
                    data-testid="audit-candidate-name"
                    className="text-2xl font-bold text-white"
                  >
                    {detail.candidate.name}
                  </h1>
                  <span
                    data-testid="audit-status-badge"
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                      detail.status === "SUBMITTED"
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        : detail.status === "EXPIRED"
                        ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                        : "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                    }`}
                  >
                    {detail.status}
                  </span>
                </div>
                <p
                  data-testid="audit-candidate-email"
                  className="text-sm text-slate-400"
                >
                  {detail.candidate.email} • Session ID:{" "}
                  <span className="font-mono text-xs text-slate-300">
                    {detail.sessionId}
                  </span>
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs bg-slate-950/70 p-4 rounded-lg border border-slate-800">
                <div>
                  <div className="text-slate-500">Started At</div>
                  <div className="text-slate-200 font-medium mt-0.5">
                    {new Date(detail.startedAt).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Server Deadline</div>
                  <div className="text-slate-200 font-medium mt-0.5">
                    {new Date(detail.expiresAt).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Submitted At</div>
                  <div className="text-slate-200 font-medium mt-0.5">
                    {detail.submittedAt
                      ? new Date(detail.submittedAt).toLocaleString()
                      : "Pending / None"}
                  </div>
                </div>
              </div>
            </div>

            {/* Fallback Warning Banner for Corrupt or Missing Telemetry */}
            {(detail.integritySummary.hasCorruptTelemetry ||
              detail.integritySummary.hasMissingTelemetryWarning ||
              detail.events.length === 0) && (
              <div
                data-testid="telemetry-fallback-warning"
                className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm flex items-start gap-3"
              >
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    Telemetry Fallback / Completeness Notice
                  </div>
                  <p className="text-amber-200/80 text-xs leading-relaxed">
                    {detail.integritySummary.hasCorruptTelemetry
                      ? `Detected ${detail.integritySummary.corruptEventIds.length} malformed or corrupt telemetry record(s). Affected records are safely isolated below with fallback metadata rendering.`
                      : detail.events.length === 0
                      ? "No integrity telemetry events have been received for this session yet (candidate may have stayed focused for <30s or blocked telemetry)."
                      : "Expected periodic 30-second visual heartbeat snapshots appear incomplete relative to session duration."}
                  </p>
                </div>
              </div>
            )}

            {/* Integrity Summary Metrics & Flags */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Tab Blur Events</div>
                <div
                  data-testid="summary-blur-count"
                  className="text-2xl font-bold text-white mt-1"
                >
                  {detail.integritySummary.totalBlurEvents}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Tab Focus Events</div>
                <div
                  data-testid="summary-focus-count"
                  className="text-2xl font-bold text-white mt-1"
                >
                  {detail.integritySummary.totalFocusEvents}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Clipboard Pastes</div>
                <div
                  data-testid="summary-paste-count"
                  className="text-2xl font-bold text-white mt-1"
                >
                  {detail.integritySummary.totalPasteEvents}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Visual Heartbeats</div>
                <div
                  data-testid="summary-snapshot-count"
                  className="text-2xl font-bold text-emerald-400 mt-1"
                >
                  {detail.integritySummary.totalSnapshotEvents}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 col-span-2 sm:col-span-1">
                <div className="text-xs text-slate-400">Flagged Events</div>
                <div
                  data-testid="summary-flagged-count"
                  className={`text-2xl font-bold mt-1 ${
                    detail.integritySummary.flaggedEventCount > 0
                      ? "text-amber-400"
                      : "text-slate-200"
                  }`}
                >
                  {detail.integritySummary.flaggedEventCount}
                </div>
              </div>
            </div>

            {/* Aggregated Review Flags Explanation Box */}
            <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-indigo-400" />
                  Integrity Review Indicators ({detail.integritySummary.flags.length})
                </h2>
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                  Flags are human-review indicators, not automatic proof of misconduct.
                </span>
              </div>

              {detail.integritySummary.flags.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  No anomalous integrity flags triggered during this assessment session.
                </div>
              ) : (
                <div
                  data-testid="integrity-flags-list"
                  className="grid grid-cols-1 md:grid-cols-2 gap-3"
                >
                  {detail.integritySummary.flags.map((flag, idx) => (
                    <div
                      key={`${flag.code}-${idx}`}
                      className="p-3.5 rounded-lg bg-slate-950/90 border border-amber-500/30 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-amber-300">
                          {flag.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            flag.severity === "HIGH"
                              ? "bg-rose-500/20 text-rose-300"
                              : flag.severity === "MEDIUM"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {flag.severity}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {flag.description}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Two-Column Audit Inspection: Submitted Code & Chronological Timeline */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Submitted Code Viewer (Safe React text rendering prevents XSS) */}
              <div className="lg:col-span-7 bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
                <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Submitted Code
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono uppercase">
                      {detail.language}
                    </span>
                    {detail.submissionSource && (
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                        {detail.submissionSource}
                      </span>
                    )}
                  </div>
                </div>

                {detail.submittedCode ? (
                  <div className="p-4 bg-slate-950 overflow-x-auto flex-1">
                    <pre
                      data-testid="audit-submitted-code"
                      className="text-xs font-mono text-slate-200 leading-6"
                    >
                      {detail.submittedCode.split("\n").map((line, i) => (
                        <div key={i} className="flex">
                          <span className="select-none w-10 pr-3 text-right text-slate-600 shrink-0">
                            {i + 1}
                          </span>
                          <code className="whitespace-pre">{line}</code>
                        </div>
                      ))}
                    </pre>
                  </div>
                ) : (
                  <div className="p-12 text-center text-xs text-slate-500">
                    No code was submitted for this session.
                  </div>
                )}
              </div>

              {/* Chronological Integrity Timeline */}
              <div className="lg:col-span-5 bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[640px]">
                <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-400" />
                    <h2 className="text-sm font-semibold text-white">
                      Chronological Integrity Timeline
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    {detail.events.length} events
                  </span>
                </div>

                <div
                  data-testid="audit-timeline-list"
                  className="p-5 overflow-y-auto space-y-4 flex-1"
                >
                  {detail.events.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      No telemetry events recorded for this session.
                    </div>
                  ) : (
                    detail.events.map((ev) => (
                      <div
                        key={ev.id}
                        data-testid={`timeline-event-${ev.eventType}`}
                        className={`relative pl-5 border-l-2 space-y-1.5 ${
                          ev.isFlagged
                            ? "border-amber-500"
                            : "border-slate-700"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {renderEventBadge(ev)}
                          <span className="text-[11px] font-mono text-slate-400">
                            {new Date(ev.clientTimestamp).toLocaleTimeString()}
                          </span>
                        </div>

                        {/* Event Metadata Summary */}
                        <div className="text-xs text-slate-300 bg-slate-950/80 border border-slate-800/80 rounded-lg p-2.5 font-mono break-all">
                          {ev.isCorrupt ? (
                            <span className="text-rose-300">
                              [Fallback] Corrupt telemetry payload isolated safely.
                            </span>
                          ) : ev.eventType === "clipboard_paste" ? (
                            <span>
                              characterCount:{" "}
                              <strong className="text-white">
                                {String(ev.metadata?.characterCount ?? 0)}
                              </strong>{" "}
                              • source:{" "}
                              <strong
                                className={
                                  ev.metadata?.blocked
                                    ? "text-rose-300"
                                    : "text-emerald-300"
                                }
                              >
                                {ev.metadata?.blocked
                                  ? "EXTERNAL_BLOCKED"
                                  : String(
                                      ev.metadata?.pasteSource ?? "ALLOWED"
                                    )}
                              </strong>{" "}
                              (content redacted)
                            </span>
                          ) : ev.eventType === "snapshot" ? (
                            <span>
                              heartbeat #{String(ev.metadata?.sequenceNumber ?? "?")} •{" "}
                              {String(
                                ev.metadata?.snapshotType ?? "heartbeat"
                              )}{" "}
                              {ev.metadata?.cameraLive !== undefined &&
                                `• cam:${ev.metadata.cameraLive ? "ON" : "OFF"} • screen:${
                                  ev.metadata.screenLive ? "ON" : "OFF"
                                }`}
                            </span>
                          ) : (
                            <span>
                              source:{" "}
                              {String(ev.metadata?.triggerSource ?? "browser")} •
                              visibility:{" "}
                              {String(ev.metadata?.visibilityState ?? "n/a")}
                            </span>
                          )}
                        </div>

                        {ev.flagReasons.length > 0 && (
                          <div className="space-y-1">
                            {ev.flagReasons.map((reason, idx) => (
                              <div
                                key={idx}
                                className="text-[11px] text-amber-300 flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>{reason}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </ReviewerShell>
  );
}
