"use client";

import React, { useRef } from "react";
import type { SupportedLanguage } from "@/types/assessment";
import {
  evaluateEditorPaste,
  type PasteGuardDecision,
} from "@/lib/proctoring/pasteAndTabGuard";

interface CodeEditorProps {
  code: string;
  language: SupportedLanguage;
  disabled?: boolean;
  onChange: (newCode: string) => void;
  onPasteEvaluated: (decision: PasteGuardDecision) => void;
}

export function CodeEditor({
  code,
  language,
  disabled = false,
  onChange,
  onPasteEvaluated,
}: CodeEditorProps) {
  const internalCopiedBufferRef = useRef<string | null>(null);

  const lines = code.split("\n");
  const lineCount = Math.max(1, lines.length);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (disabled) return;
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const indent = "    ";
      const updated = code.substring(0, start) + indent + code.substring(end);
      onChange(updated);
      requestAnimationFrame(() => {
        target.selectionStart = start + indent.length;
        target.selectionEnd = start + indent.length;
      });
    }
  }

  function recordInternalCopyOrCut(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    try {
      const target = e.currentTarget;
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      if (end > start) {
        const selected = target.value.substring(start, end);
        internalCopiedBufferRef.current = selected;
      }
    } catch {
      // Ignore selection read errors
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    try {
      if (disabled) {
        e.preventDefault();
        return;
      }

      const pastedText = e.clipboardData?.getData("text/plain") ?? "";
      const decision = evaluateEditorPaste(
        pastedText,
        internalCopiedBufferRef.current
      );

      if (!decision.allowed) {
        // Block external paste completely!
        e.preventDefault();
      }

      onPasteEvaluated(decision);
    } catch {
      // Fail-safe: block uncertain external paste if clipboard API threw error
      e.preventDefault();
      onPasteEvaluated({
        allowed: false,
        source: "EXTERNAL_BLOCKED",
        characterCount: 0,
      });
    }
  }

  return (
    <div className="relative flex-1 flex flex-col bg-slate-950 overflow-hidden border-t border-slate-800">
      {/* Subtle language & status bar */}
      <div className="h-8 px-4 bg-slate-900/90 border-b border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-indigo-300">
          {language} workspace
        </span>
        <span>
          {lineCount} {lineCount === 1 ? "line" : "lines"} •{" "}
          {disabled
            ? "Locked (Read-Only)"
            : "Internal Copy/Paste Allowed • External Paste Blocked"}
        </span>
      </div>

      {/* Main editing surface */}
      <div className="relative flex-1 flex overflow-auto font-mono text-sm">
        {/* Line numbers gutter */}
        <div
          aria-hidden="true"
          className="select-none py-4 px-3 text-right bg-slate-900/50 border-r border-slate-800/80 text-slate-500 leading-6 min-w-[3.25rem]"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx + 1}>{idx + 1}</div>
          ))}
        </div>

        {/* Code input textarea */}
        <textarea
          data-testid="code-editor-textarea"
          aria-label="Code Editor"
          value={code}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onCopy={recordInternalCopyOrCut}
          onCut={recordInternalCopyOrCut}
          onPaste={handlePaste}
          onDrop={(e) => {
            // Prevent drag-and-drop external text bypass!
            e.preventDefault();
            onPasteEvaluated({
              allowed: false,
              source: "EXTERNAL_BLOCKED",
              characterCount: e.dataTransfer?.getData("text/plain")?.length ?? 0,
            });
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="flex-1 w-full p-4 bg-transparent text-slate-100 leading-6 resize-none focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed whitespace-pre overflow-x-auto"
        />
      </div>
    </div>
  );
}
