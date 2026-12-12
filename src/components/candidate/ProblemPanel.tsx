import React from "react";
import type { CodingProblem } from "@/lib/problem";
import { FileCode2, Terminal } from "lucide-react";

interface ProblemPanelProps {
  problem: CodingProblem;
}

export function ProblemPanel({ problem }: ProblemPanelProps) {
  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-slate-900/40 text-slate-200">
      <div>
        <div className="flex items-center gap-2.5 mb-2">
          <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
            {problem.difficulty}
          </span>
          <span className="text-xs text-slate-400 flex items-center gap-1">
            <FileCode2 className="w-3.5 h-3.5" />
            Question 1 of 1
          </span>
        </div>
        <h1
          data-testid="problem-title"
          className="text-xl font-bold text-white tracking-tight"
        >
          {problem.title}
        </h1>
      </div>

      {/* Problem Statement */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
          Problem Statement
        </h2>
        <div className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
          {problem.problemStatement}
        </div>
      </section>

      {/* Input / Output Formats */}
      <div className="grid grid-cols-1 gap-4">
        <section className="p-4 rounded-lg bg-slate-900/80 border border-slate-800">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Input Format
          </h2>
          <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
            {problem.inputFormat}
          </div>
        </section>

        <section className="p-4 rounded-lg bg-slate-900/80 border border-slate-800">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Output Format
          </h2>
          <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
            {problem.outputFormat}
          </div>
        </section>
      </div>

      {/* Constraints */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
          Constraints
        </h2>
        <ul className="list-disc list-inside space-y-1 text-xs font-mono text-slate-300 bg-slate-900/60 p-3.5 rounded-lg border border-slate-800">
          {problem.constraints.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </section>

      {/* Sample Input & Output */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
          <Terminal className="w-3.5 h-3.5" />
          Example
        </h2>
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">
            Sample Input
          </div>
          <pre className="text-xs font-mono text-slate-200 overflow-x-auto">
            {problem.sampleInput}
          </pre>
        </div>

        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">
            Sample Output
          </div>
          <pre className="text-xs font-mono text-emerald-300 overflow-x-auto">
            {problem.sampleOutput}
          </pre>
        </div>
      </section>

      {/* Explanation */}
      <section className="space-y-2 pb-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
          Example Explanation
        </h2>
        <div className="text-xs text-slate-300 leading-relaxed whitespace-pre-line bg-slate-900/50 p-3.5 rounded-lg border border-slate-800">
          {problem.explanation}
        </div>
      </section>
    </div>
  );
}
