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
  Video,
  Smartphone,
  Users,
  X,
} from "lucide-react";
import { ReviewerLoginGate } from "@/components/reviewer/ReviewerLoginGate";
import { ReviewerShell } from "@/components/reviewer/ReviewerShell";
import type {
  ParsedIntegrityEvent,
  ReviewerEvidenceItem,
  ReviewerSessionDetail,
  ViolationType,
} from "@/types/assessment";

export default function ReviewerSessionAuditDetailPage() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<ReviewerSessionDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [evidenceFilter, setEvidenceFilter] = useState<string>("ALL");
  const [lightboxItem, setLightboxItem] = useState<ReviewerEvidenceItem | null>(
    null
  );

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

  function formatViolationLabel(vType: ViolationType): string {
    switch (vType) {
      case "PHONE_DETECTED":
        return "Mobile Phone Detected";
      case "MULTIPLE_TAB_SWITCH":
        return "Tab Switch / Multi-Tab Snapshot";
      case "PROLONGED_TAB_SWITCH_RECORDING":
        return "Prolonged Tab Away (>5s) Screen Recording";
      case "PROLONGED_TAB_RETURN_SNAPSHOT":
        return "Tab Return Snapshot (>5s Absence)";
      case "FACE_MISSING":
        return "Candidate Face Missing";
      case "MULTIPLE_FACES":
        return "Multiple Faces Detected";
      case "CAMERA_OBSTRUCTED":
        return "Camera Obstructed / Covered";
      default:
        return vType;
    }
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
      case "phone_detected":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
            <Smartphone className="w-3.5 h-3.5" />
            Mobile Phone Detected
          </span>
        );
      case "face_missing":
      case "multiple_faces":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <Users className="w-3.5 h-3.5" />
            {ev.eventType === "multiple_faces"
              ? "Multiple Faces Detected"
              : "Candidate Face Disappeared"}
          </span>
        );
      case "camera_obstructed":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-500/20 text-amber-300 border border-amber-500/40">
            <Camera className="w-3.5 h-3.5" />
            Camera Lens Obstructed
          </span>
        );
      case "prolonged_tab_away":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
            <Video className="w-3.5 h-3.5" />
            Tab Away &gt; 5s (Recording Triggered)
          </span>
        );
      case "multiple_tabs_detected":
      case "integrity_blur":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <EyeOff className="w-3.5 h-3.5" />
            {ev.eventType === "multiple_tabs_detected"
              ? "Multiple Tabs Detected"
              : "Tab / Window Focus Lost"}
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
            Clipboard Paste Event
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

  const filteredEvidence =
    detail?.evidence.filter((item) => {
      if (evidenceFilter === "ALL") return true;
      if (evidenceFilter === "RECORDINGS") {
        return item.mediaType === "SCREEN_RECORDING";
      }
      if (evidenceFilter === "SNAPSHOTS") {
        return item.mediaType === "SNAPSHOT";
      }
      return item.violationType === evidenceFilter;
    }) ?? [];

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
              Loading full assessment audit & captured evidence...
            </span>
          </div>
        ) : error || !detail ? (
          <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {error || "Session audit not found."}
          </div>
        ) : (
          <>
            {/* Top Candidate Metadata & Risk Alert Header */}
            <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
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

                  <span
                    data-testid="audit-risk-badge"
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      detail.integritySummary.risk.riskLevel === "CRITICAL"
                        ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                        : detail.integritySummary.risk.riskLevel === "HIGH"
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        : detail.integritySummary.risk.riskLevel === "MODERATE"
                        ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                        : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    }`}
                  >
                    {detail.integritySummary.risk.riskLevel} RISK (
                    {detail.integritySummary.risk.riskScore}/100)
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

                {detail.integritySummary.risk.isHighRiskAlert && (
                  <p
                    data-testid="audit-risk-reasons"
                    className="text-xs text-rose-300 font-medium pt-0.5"
                  >
                    Risk Alert Triggers:{" "}
                    {detail.integritySummary.risk.reasons.join(" • ")}
                  </p>
                )}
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
                      ? "No integrity telemetry events have been received for this session yet."
                      : "Expected periodic 30-second visual heartbeat snapshots appear incomplete relative to session duration."}
                  </p>
                </div>
              </div>
            )}

            {/* Integrity & Evidence Summary KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Tab Blurs</div>
                <div
                  data-testid="summary-blur-count"
                  className="text-2xl font-bold text-white mt-1"
                >
                  {detail.integritySummary.totalBlurEvents}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Phone Alerts</div>
                <div
                  data-testid="summary-phone-count"
                  className={`text-2xl font-bold mt-1 ${
                    detail.integritySummary.totalPhoneViolations > 0
                      ? "text-rose-400"
                      : "text-white"
                  }`}
                >
                  {detail.integritySummary.totalPhoneViolations}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
                <div className="text-xs text-slate-400">Face / Cam Issues</div>
                <div
                  data-testid="summary-face-count"
                  className={`text-2xl font-bold mt-1 ${
                    detail.integritySummary.totalFaceViolations +
                      detail.integritySummary.totalCameraObstructions >
                    0
                      ? "text-amber-400"
                      : "text-white"
                  }`}
                >
                  {detail.integritySummary.totalFaceViolations +
                    detail.integritySummary.totalCameraObstructions}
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
                <div className="text-xs text-slate-400">
                  Snapshots / Videos
                </div>
                <div
                  data-testid="summary-evidence-count"
                  className="text-2xl font-bold text-indigo-400 mt-1"
                >
                  {detail.integritySummary.totalSnapshotEvidenceCount} /{" "}
                  {detail.integritySummary.totalRecordingEvidenceCount}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800">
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

            {/* Assessor Captured Evidence Gallery (Snapshots & Screen Recordings) */}
            <div
              data-testid="assessor-evidence-gallery"
              className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Camera className="w-4 h-4 text-indigo-400" />
                    Captured Violation Snapshots & Screen Recordings (
                    {detail.evidence.length})
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Protected assessor-only evidence artifacts securely linked
                    to {detail.candidate.name}.
                  </p>
                </div>

                <select
                  data-testid="evidence-type-filter"
                  value={evidenceFilter}
                  onChange={(e) => setEvidenceFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 self-start"
                >
                  <option value="ALL">All Evidence ({detail.evidence.length})</option>
                  <option value="SNAPSHOTS">Snapshots Only</option>
                  <option value="RECORDINGS">Screen Recordings Only</option>
                  <option value="PHONE_DETECTED">Phone Detection</option>
                  <option value="FACE_MISSING">Face Missing</option>
                  <option value="MULTIPLE_FACES">Multiple Faces</option>
                  <option value="CAMERA_OBSTRUCTED">Camera Obstructed</option>
                  <option value="MULTIPLE_TAB_SWITCH">Tab Switch Snapshot</option>
                  <option value="PROLONGED_TAB_SWITCH_RECORDING">
                    Tab &gt; 5s Recording
                  </option>
                </select>
              </div>

              {filteredEvidence.length === 0 ? (
                <div className="py-10 text-center rounded-lg bg-slate-950/60 border border-slate-800/80 text-xs text-slate-500">
                  No captured violation snapshots or recordings match the
                  selected filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredEvidence.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`evidence-card-${item.violationType}`}
                      className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden flex flex-col justify-between shadow-md"
                    >
                      <div className="relative aspect-video bg-slate-900 flex items-center justify-center overflow-hidden">
                        {item.mediaType === "SCREEN_RECORDING" ? (
                          <video
                            data-testid="evidence-video-player"
                            src={item.mediaUrl}
                            controls
                            preload="metadata"
                            className="w-full h-full object-contain bg-black"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            data-testid="evidence-snapshot-img"
                            src={item.mediaUrl}
                            alt={formatViolationLabel(item.violationType)}
                            onClick={() => setLightboxItem(item)}
                            className="w-full h-full object-cover cursor-pointer hover:opacity-90 transition-opacity"
                          />
                        )}
                        <span
                          className={`absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            item.mediaType === "SCREEN_RECORDING"
                              ? "bg-rose-600/90 text-white"
                              : "bg-slate-900/90 text-indigo-300 border border-indigo-500/30"
                          }`}
                        >
                          {item.mediaType === "SCREEN_RECORDING"
                            ? `VIDEO${
                                item.durationMs
                                  ? ` (${(item.durationMs / 1000).toFixed(1)}s)`
                                  : ""
                              }`
                            : "SNAPSHOT"}
                        </span>
                      </div>

                      <div className="p-3.5 space-y-1.5 text-xs">
                        <div className="font-semibold text-amber-300">
                          {formatViolationLabel(item.violationType)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                          <span>
                            {new Date(
                              item.clientTimestamp
                            ).toLocaleTimeString()}
                          </span>
                          <span>
                            {(item.byteSize / 1024).toFixed(1)} KB
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Aggregated Review Flags Explanation Box */}
            <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-indigo-400" />
                  Integrity Review Indicators (
                  {detail.integritySummary.flags.length})
                </h2>
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                  Flags are human-review indicators backed by timestamped
                  evidence.
                </span>
              </div>

              {detail.integritySummary.flags.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  No anomalous integrity flags triggered during this assessment
                  session.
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
                      Chronological Event History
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

                        <div className="text-xs text-slate-300 bg-slate-950/80 border border-slate-800/80 rounded-lg p-2.5 font-mono break-all">
                          {ev.isCorrupt ? (
                            <span className="text-rose-300">
                              [Fallback] Corrupt telemetry payload isolated
                              safely.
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
                              heartbeat #
                              {String(ev.metadata?.sequenceNumber ?? "?")} •{" "}
                              {String(ev.metadata?.snapshotType ?? "heartbeat")}{" "}
                              {ev.metadata?.cameraLive !== undefined &&
                                `• cam:${
                                  ev.metadata.cameraLive ? "ON" : "OFF"
                                } • screen:${
                                  ev.metadata.screenLive ? "ON" : "OFF"
                                }`}
                            </span>
                          ) : (
                            <span>
                              {JSON.stringify(ev.metadata ?? {})}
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

            {/* Full-Resolution Snapshot Lightbox Modal */}
            {lightboxItem && (
              <div
                onClick={() => setLightboxItem(null)}
                className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-6"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-3xl w-full bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
                >
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-bold text-white">
                        {formatViolationLabel(lightboxItem.violationType)}
                      </div>
                      <div className="text-xs text-slate-400 font-mono">
                        Captured:{" "}
                        {new Date(lightboxItem.clientTimestamp).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLightboxItem(null)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="bg-black flex items-center justify-center p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={lightboxItem.mediaUrl}
                      alt={lightboxItem.violationType}
                      className="max-h-[70vh] w-auto rounded-lg"
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </ReviewerShell>
  );
}
