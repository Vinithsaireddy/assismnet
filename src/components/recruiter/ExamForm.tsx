"use client";

import React, { useState } from "react";
import { DEFAULT_PROCTORING_CONFIG, type ProctoringConfig } from "@/config/proctoring";
import type { ExamRecord, PassingType } from "@/types/exam";
import { AlertCircle, Loader2, Shield } from "lucide-react";

export interface ExamFormValues {
  title: string;
  description: string;
  instructions: string;
  durationMinutes: number;
  startsAt: string | null;
  endsAt: string | null;
  passingType: PassingType;
  passingValue: number;
  negativeMarking: boolean;
  negativeMarkFraction: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  proctoring: ProctoringConfig;
}

interface ExamFormProps {
  initial?: ExamRecord;
  lockedNotice?: boolean;
  submitLabel: string;
  onCancel?: () => void;
  onSubmit: (values: ExamFormValues) => Promise<void>;
}

function toLocalDateTimeValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ExamForm({
  initial,
  lockedNotice = false,
  submitLabel,
  onCancel,
  onSubmit,
}: ExamFormProps) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [durationMinutes, setDurationMinutes] = useState(
    initial?.durationMinutes ?? 30
  );
  const [startsAt, setStartsAt] = useState(
    toLocalDateTimeValue(initial?.startsAt)
  );
  const [endsAt, setEndsAt] = useState(toLocalDateTimeValue(initial?.endsAt));
  const [passingType, setPassingType] = useState<PassingType>(
    initial?.passingType ?? "PERCENT"
  );
  const [passingValue, setPassingValue] = useState(
    initial?.passingValue ?? 60
  );
  const [negativeMarking, setNegativeMarking] = useState(
    initial?.negativeMarking ?? false
  );
  const [negativeMarkFraction, setNegativeMarkFraction] = useState(
    initial?.negativeMarkFraction ?? 0.25
  );
  const [shuffleQuestions, setShuffleQuestions] = useState(
    initial?.shuffleQuestions ?? false
  );
  const [shuffleOptions, setShuffleOptions] = useState(
    initial?.shuffleOptions ?? false
  );
  const [proctoring, setProctoring] = useState<ProctoringConfig>(
    initial?.proctoring ?? DEFAULT_PROCTORING_CONFIG
  );

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        durationMinutes: Number(durationMinutes),
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        passingType,
        passingValue: Number(passingValue),
        negativeMarking,
        negativeMarkFraction: Number(negativeMarkFraction),
        shuffleQuestions,
        shuffleOptions,
        proctoring,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save exam settings."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div
          role="alert"
          data-testid="exam-form-error"
          className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {lockedNotice && (
        <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
          This published exam already has attempts. Only title, description,
          instructions, and extending the end window can be changed without
          cloning.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Exam Title <span className="text-rose-400">*</span>
          </label>
          <input
            type="text"
            data-testid="exam-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Backend Engineering Assessment"
            required
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Description
          </label>
          <textarea
            rows={2}
            data-testid="exam-description-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief summary for recruiters and candidates"
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Candidate Instructions
          </label>
          <textarea
            rows={3}
            data-testid="exam-instructions-input"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Rules, scoring notes, and instructions shown before the candidate starts"
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Duration (minutes)
          </label>
          <input
            type="number"
            min={1}
            max={600}
            data-testid="exam-duration-input"
            disabled={lockedNotice}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white disabled:opacity-50"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Passing Type
            </label>
            <select
              data-testid="exam-passing-type"
              disabled={lockedNotice}
              value={passingType}
              onChange={(e) => setPassingType(e.target.value as PassingType)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white disabled:opacity-50"
            >
              <option value="PERCENT">Percentage (%)</option>
              <option value="MARKS">Absolute Marks</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Passing Threshold
            </label>
            <input
              type="number"
              min={1}
              step="0.5"
              data-testid="exam-passing-value"
              disabled={lockedNotice}
              value={passingValue}
              onChange={(e) => setPassingValue(Number(e.target.value))}
              className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white disabled:opacity-50"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Window Starts At (optional)
          </label>
          <input
            type="datetime-local"
            disabled={lockedNotice}
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white disabled:opacity-50"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Window Ends At (optional)
          </label>
          <input
            type="datetime-local"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
          />
        </div>
      </div>

      {/* Scoring & Randomization */}
      <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Scoring & Randomization
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={negativeMarking}
              onChange={(e) => setNegativeMarking(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-indigo-600"
            />
            <span>Enable negative marking</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-indigo-600"
            />
            <span>Shuffle question order</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={shuffleOptions}
              onChange={(e) => setShuffleOptions(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-indigo-600"
            />
            <span>Shuffle MCQ options</span>
          </label>
        </div>

        {negativeMarking && (
          <div className="pt-1 flex items-center gap-3 text-xs">
            <label className="text-slate-400">
              Penalty fraction per wrong answer:
            </label>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              disabled={lockedNotice}
              value={negativeMarkFraction}
              onChange={(e) => setNegativeMarkFraction(Number(e.target.value))}
              className="w-24 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-white"
            />
          </div>
        )}
      </div>

      {/* Per-Exam Proctoring Settings */}
      <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-400">
          <Shield className="w-4 h-4" />
          Per-Exam Proctoring & Retention Policy
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              data-testid="proctoring-camera-required"
              disabled={lockedNotice}
              checked={proctoring.cameraRequired}
              onChange={(e) =>
                setProctoring({ ...proctoring, cameraRequired: e.target.checked })
              }
            />
            <span>Camera required</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={proctoring.micRequired}
              onChange={(e) =>
                setProctoring({ ...proctoring, micRequired: e.target.checked })
              }
            />
            <span>Mic check</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={proctoring.screenShareRequired}
              onChange={(e) =>
                setProctoring({
                  ...proctoring,
                  screenShareRequired: e.target.checked,
                })
              }
            />
            <span>Screen share</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={lockedNotice}
              checked={proctoring.fullscreenRequired}
              onChange={(e) =>
                setProctoring({
                  ...proctoring,
                  fullscreenRequired: e.target.checked,
                })
              }
            />
            <span>Fullscreen</span>
          </label>
          {(["blockExternalPaste","blockRightClick"] as const).map(key=>
            <label key={key}><input type="checkbox" disabled={lockedNotice}
              checked={proctoring.clipboard[key]} onChange={e=>setProctoring({
                ...proctoring,clipboard:{...proctoring.clipboard,[key]:e.target.checked}
              })}/> {key==="blockExternalPaste"?"Block paste":"Block right-click"}</label>)}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2">
            <label className="flex items-center justify-between">
              <span className="font-medium text-slate-200">Tab monitoring</span>
              <input
                type="checkbox"
                disabled={lockedNotice}
                checked={proctoring.tabSwitch.enabled}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    tabSwitch: {
                      ...proctoring.tabSwitch,
                      enabled: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Max violations:</span>
              <input
                type="number"
                min={1}
                max={20}
                disabled={lockedNotice}
                value={proctoring.tabSwitch.maxViolations}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    tabSwitch: {
                      ...proctoring.tabSwitch,
                      maxViolations: Number(e.target.value),
                    },
                  })
                }
                className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
              />
            </div>
            <label className="flex items-center justify-between">
              <span className="text-slate-400">Auto-submit on limit</span>
              <input
                type="checkbox"
                disabled={lockedNotice}
                checked={proctoring.tabSwitch.autoSubmit}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    tabSwitch: {
                      ...proctoring.tabSwitch,
                      autoSubmit: e.target.checked,
                    },
                  })
                }
              />
            </label>
          </div>

          <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2">
            <div className="font-medium text-slate-200">Camera checks</div>
            {(["face","gaze","phone"] as const).map(k=><label className="flex gap-2" key={k}>
              <input type="checkbox" checked={proctoring[k].enabled} disabled={lockedNotice || !proctoring.cameraRequired}
                onChange={e=>setProctoring({...proctoring,[k]:{...proctoring[k],enabled:e.target.checked}})}/>
              {{face:"Face count and pose",gaze:"Horizontal gaze",phone:"Phone detection"}[k]}
            </label>)}
            <label className="flex justify-between">Phone duration (sec)
              <input className="w-16 bg-slate-950" type="number" min={1} max={60} value={proctoring.phone.sustainedSeconds}
                disabled={lockedNotice} onChange={e=>setProctoring({...proctoring,phone:{...proctoring.phone,sustainedSeconds:Number(e.target.value)}})}/>
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-400">Face checks (sec)</span>
              <input
                type="number"
                min={1}
                max={60}
                disabled={lockedNotice}
                value={proctoring.face.sustainedSeconds}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    face: {
                      ...proctoring.face,
                      sustainedSeconds: Number(e.target.value),
                    },
                  })
                }
                className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-400">Gaze checks (sec)</span>
              <input
                type="number"
                min={1}
                max={60}
                disabled={lockedNotice}
                value={proctoring.gaze.sustainedSeconds}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    gaze: {
                      ...proctoring.gaze,
                      sustainedSeconds: Number(e.target.value),
                    },
                  })
                }
                className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
              />
            </label>
          </div>

          <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2">
            <div className="font-medium text-slate-200">
              Phone & Retention
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Phone low / high:</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0.1}
                  max={0.9}
                  step={0.05}
                  disabled={lockedNotice}
                  value={proctoring.phone.lowThreshold}
                  onChange={(e) =>
                    setProctoring({
                      ...proctoring,
                      phone: {
                        ...proctoring.phone,
                        lowThreshold: Number(e.target.value),
                      },
                    })
                  }
                  className="w-14 px-1.5 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                />
                <input
                  type="number"
                  min={0.2}
                  max={0.99}
                  step={0.05}
                  disabled={lockedNotice}
                  value={proctoring.phone.highThreshold}
                  onChange={(e) =>
                    setProctoring({
                      ...proctoring,
                      phone: {
                        ...proctoring.phone,
                        highThreshold: Number(e.target.value),
                      },
                    })
                  }
                  className="w-14 px-1.5 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Retention (days):</span>
              <input
                type="number"
                min={1}
                max={3650}
                disabled={lockedNotice}
                value={proctoring.retentionDays}
                onChange={(e) =>
                  setProctoring({
                    ...proctoring,
                    retentionDays: Number(e.target.value),
                  })
                }
                className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          data-testid="exam-form-submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
