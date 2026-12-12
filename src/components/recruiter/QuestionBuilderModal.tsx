"use client";

import React, { useState } from "react";
import type {
  CodingConfig,
  CodingLanguage,
  CodingTestCase,
  DescriptiveConfig,
  Difficulty,
  McqMultiConfig,
  McqOption,
  McqSingleConfig,
  QuestionRecord,
  QuestionType,
} from "@/types/exam";
import { AlertCircle, Loader2, Plus, Trash2, X } from "lucide-react";

interface QuestionBuilderModalProps {
  examId: string;
  initial?: QuestionRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const DEFAULT_OPTIONS: McqOption[] = [
  { id: "a", text: "", isCorrect: true },
  { id: "b", text: "", isCorrect: false },
  { id: "c", text: "", isCorrect: false },
  { id: "d", text: "", isCorrect: false },
];

export function QuestionBuilderModal({
  examId,
  initial,
  onClose,
  onSaved,
}: QuestionBuilderModalProps) {
  const [type, setType] = useState<QuestionType>(initial?.type ?? "MCQ_SINGLE");
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [marks, setMarks] = useState<number>(initial?.marks ?? 4);
  const [difficulty, setDifficulty] = useState<Difficulty>(
    initial?.difficulty ?? "MEDIUM"
  );
  const [tagsRaw, setTagsRaw] = useState((initial?.tags ?? []).join(", "));
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");

  // MCQ state
  const [options, setOptions] = useState<McqOption[]>(() => {
    if (
      initial &&
      (initial.type === "MCQ_SINGLE" || initial.type === "MCQ_MULTI")
    ) {
      return (initial.config as McqSingleConfig | McqMultiConfig).options;
    }
    return DEFAULT_OPTIONS.map((o) => ({ ...o }));
  });
  const [multiScoring, setMultiScoring] = useState<"ALL_OR_NOTHING" | "PARTIAL">(
    () => {
      if (initial?.type === "MCQ_MULTI") {
        return (initial.config as McqMultiConfig).scoring;
      }
      return "ALL_OR_NOTHING";
    }
  );

  // Descriptive state
  const [rubric, setRubric] = useState(() =>
    initial?.type === "DESCRIPTIVE"
      ? (initial.config as DescriptiveConfig).rubric
      : ""
  );
  const [maxWords, setMaxWords] = useState<string>(() => {
    if (initial?.type === "DESCRIPTIVE") {
      const mw = (initial.config as DescriptiveConfig).maxWords;
      return mw ? String(mw) : "";
    }
    return "";
  });

  // Coding state
  const [languages, setLanguages] = useState<CodingLanguage[]>(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).languages
      : ["python", "javascript"]
  );
  const [timeLimitMs, setTimeLimitMs] = useState<number>(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).timeLimitMs
      : 2000
  );
  const [memoryLimitMb, setMemoryLimitMb] = useState<number>(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).memoryLimitMb
      : 256
  );
  const [starterPython, setStarterPython] = useState(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).starterCode?.python ?? ""
      : "def solve():\n    pass\n"
  );
  const [starterJs, setStarterJs] = useState(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).starterCode?.javascript ?? ""
      : "function solve() {\n}\n"
  );
  const [starterJava,setStarterJava]=useState(initial?.type==="CODING"?(initial.config as CodingConfig).starterCode?.java??"":"");
  const [testCases, setTestCases] = useState<CodingTestCase[]>(() =>
    initial?.type === "CODING"
      ? (initial.config as CodingConfig).testCases
      : [
          {
            id: "tc1",
            input: "1 2",
            expectedOutput: "3",
            visible: true,
            marks: 2,
          },
          {
            id: "tc2",
            input: "10 20",
            expectedOutput: "30",
            visible: false,
            marks: 2,
          },
        ]
  );

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function addOption() {
    const nextLetter = String.fromCharCode(97 + options.length);
    setOptions([
      ...options,
      { id: `${nextLetter}_${Date.now().toString(36).slice(-3)}`, text: "", isCorrect: false },
    ]);
  }

  function toggleSingleCorrect(idx: number) {
    setOptions(options.map((o, i) => ({ ...o, isCorrect: i === idx })));
  }

  function toggleMultiCorrect(idx: number) {
    setOptions(
      options.map((o, i) =>
        i === idx ? { ...o, isCorrect: !o.isCorrect } : o
      )
    );
  }

  function toggleLanguage(lang: CodingLanguage) {
    if (languages.includes(lang)) {
      if (languages.length > 1) {
        setLanguages(languages.filter((l) => l !== lang));
      }
    } else {
      setLanguages([...languages, lang]);
    }
  }

  function addTestCase() {
    setTestCases([
      ...testCases,
      {
        id: `tc_${testCases.length + 1}_${Date.now().toString(36).slice(-3)}`,
        input: "",
        expectedOutput: "",
        visible: false,
        marks: 1,
      },
    ]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    let config: unknown;
    let effectiveMarks = Number(marks);

    const filled = options.filter(o=>o.text.trim());
    if(type==="MCQ_SINGLE" || type==="MCQ_MULTI"){
      if(filled.length<2) return setError("Enter at least two answer options.");
      if(!filled.some(o=>o.isCorrect) || options.some(o=>o.isCorrect && !o.text.trim()))
        return setError("Mark a filled option as correct and clear any blank correct answers.");
    }
    if (type === "MCQ_SINGLE") {
      config = { options:filled };
    } else if (type === "MCQ_MULTI") {
      config = { options:filled, scoring: multiScoring };
    } else if (type === "DESCRIPTIVE") {
      config = {
        rubric: rubric.trim(),
        maxWords: maxWords.trim() ? Number(maxWords) : null,
      };
    } else {
      const sumTcMarks = testCases.reduce((s, t) => s + Number(t.marks), 0);
      effectiveMarks = sumTcMarks;
      config = {
        languages,
        timeLimitMs: Number(timeLimitMs),
        memoryLimitMb: Number(memoryLimitMb),
        starterCode: {
          ...(languages.includes("python") ? { python: starterPython } : {}),
          ...(languages.includes("java")?{java:starterJava}:{}),
          ...(languages.includes("javascript") ? { javascript: starterJs } : {}),
        },
        testCases: testCases.map((tc) => ({
          ...tc,
          marks: Number(tc.marks),
        })),
      };
    }

    const payload = {
      type,
      prompt: prompt.trim(),
      marks: effectiveMarks,
      difficulty,
      tags: tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      explanation: explanation.trim() || null,
      config,
    };

    setSaving(true);
    try {
      const url = initial
        ? `/api/exams/${examId}/questions/${initial.id}`
        : `/api/exams/${examId}/questions`;
      const res = await fetch(url, {
        method: initial ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || "Failed to save question");
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save question");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="max-w-3xl w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl my-8 max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-white">
            {initial ? "Edit Question" : "Add Question"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="question-form-error"
            className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Question Type
              </label>
              <select
                data-testid="question-type-select"
                value={type}
                onChange={(e) => {
                  if(e.target.value==="MCQ_SINGLE") toggleSingleCorrect(Math.max(0,options.findIndex(o=>o.isCorrect)));
                  setType(e.target.value as QuestionType);
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              >
                <option value="MCQ_SINGLE">MCQ (Single Correct)</option>
                <option value="MCQ_MULTI">MCQ (Multiple Correct)</option>
                <option value="DESCRIPTIVE">Descriptive (Manual Grade)</option>
                <option value="CODING">Coding Problem</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Difficulty
              </label>
              <select
                data-testid="question-difficulty-select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              >
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Marks {type === "CODING" ? "(auto-summed from tests)" : ""}
              </label>
              <input
                type="number"
                min={0.5}
                step={0.5}
                data-testid="question-marks-input"
                disabled={type === "CODING"}
                value={
                  type === "CODING"
                    ? testCases.reduce((s, t) => s + Number(t.marks), 0)
                    : marks
                }
                onChange={(e) => setMarks(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Question Prompt <span className="text-rose-400">*</span>
            </label>
            <textarea
              rows={3}
              required
              data-testid="question-prompt-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Write the complete question statement..."
              className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Tags (comma separated)
              </label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="e.g. algorithms, http, sql"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Explanation (optional, hidden from candidates)
              </label>
              <input
                type="text"
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="Shown to reviewers during grading"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>
          </div>

          {/* Type-specific builders */}
          {(type === "MCQ_SINGLE" || type === "MCQ_MULTI") && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Answer Options (mark{" "}
                  {type === "MCQ_SINGLE"
                    ? "1 correct option"
                    : "1 or more correct options"}
                  )
                </span>
                {type === "MCQ_MULTI" && (
                  <select
                    data-testid="mcq-multi-scoring"
                    value={multiScoring}
                    onChange={(e) =>
                      setMultiScoring(
                        e.target.value as "ALL_OR_NOTHING" | "PARTIAL"
                      )
                    }
                    className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                  >
                    <option value="ALL_OR_NOTHING">All-or-Nothing</option>
                    <option value="PARTIAL">Partial Scoring</option>
                  </select>
                )}
              </div>

              <p className="text-xs text-slate-300">Fill at least two options and select the correct answer(s). Unused blank options are skipped.</p>
              <div className="space-y-2">
                {options.map((opt, idx) => (
                  <div key={opt.id} className="flex items-center gap-2">
                    <input
                      type={type === "MCQ_SINGLE" ? "radio" : "checkbox"}
                      name="mcq-correct"
                      data-testid={`option-correct-${idx}`}
                      checked={opt.isCorrect}
                      onChange={() =>
                        type === "MCQ_SINGLE"
                          ? toggleSingleCorrect(idx)
                          : toggleMultiCorrect(idx)
                      }
                      className="text-indigo-600"
                    />
                    <input
                      type="text"
                      data-testid={`option-text-${idx}`}
                      value={opt.text}
                      onChange={(e) =>
                        setOptions(
                          options.map((o, i) =>
                            i === idx ? { ...o, text: e.target.value } : o
                          )
                        )
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setOptions(options.filter((_, i) => i !== idx))
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={options.length>=10}
                onClick={addOption}
                className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Option
              </button>
            </div>
          )}

          {type === "DESCRIPTIVE" && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Grading Rubric (for reviewers)
                </label>
                <textarea
                  rows={2}
                  data-testid="descriptive-rubric-input"
                  value={rubric}
                  onChange={(e) => setRubric(e.target.value)}
                  placeholder="Key points to award marks for..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                />
              </div>
              <div className="flex items-center gap-3 text-xs">
                <label className="text-slate-400">
                  Word limit (optional):
                </label>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  value={maxWords}
                  onChange={(e) => setMaxWords(e.target.value)}
                  placeholder="No limit"
                  className="w-28 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>
          )}

          {type === "CODING" && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-medium text-slate-300">Languages:</span>
                  {(["python", "javascript", "java"] as CodingLanguage[]).map(
                    (lang) => (
                      <label key={lang} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={languages.includes(lang)}
                          onChange={() => toggleLanguage(lang)}
                        />
                        <span className="capitalize">{lang}</span>
                      </label>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">Time (ms):</span>
                  <input
                    type="number"
                    min={100}
                    max={30000}
                    value={timeLimitMs}
                    onChange={(e) => setTimeLimitMs(Number(e.target.value))}
                    className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                  />
                  <span className="text-slate-400">Mem (MB):</span>
                  <input
                    type="number"
                    min={16}
                    max={1024}
                    value={memoryLimitMb}
                    onChange={(e) => setMemoryLimitMb(Number(e.target.value))}
                    className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
              </div>

              {languages.includes("python") && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Python Starter Code
                  </label>
                  <textarea
                    rows={2}
                    value={starterPython}
                    onChange={(e) => setStarterPython(e.target.value)}
                    className="w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-xs text-white"
                  />
                </div>
              )}

              {languages.includes("java") && <label className="block text-xs text-slate-400">Java Starter Code
                <textarea value={starterJava} onChange={e=>setStarterJava(e.target.value)} rows={3} className="w-full p-2 bg-slate-900 font-mono text-white"/>
              </label>}
              {languages.includes("javascript") && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    JavaScript Starter Code
                  </label>
                  <textarea
                    rows={2}
                    value={starterJs}
                    onChange={(e) => setStarterJs(e.target.value)}
                    className="w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-xs text-white"
                  />
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Test Cases (visible & hidden)
                  </span>
                  <button
                    type="button"
                    disabled={testCases.length>=50}
                    onClick={addTestCase}
                    className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Test Case
                  </button>
                </div>

                {testCases.map((tc, idx) => (
                  <div
                    key={tc.id}
                    className="grid grid-cols-12 gap-2 items-center bg-slate-900/80 p-2 rounded-lg border border-slate-800 text-xs"
                  >
                    <input
                      type="text"
                      value={tc.input}
                      onChange={(e) =>
                        setTestCases(
                          testCases.map((t, i) =>
                            i === idx ? { ...t, input: e.target.value } : t
                          )
                        )
                      }
                      placeholder="stdin"
                      className="col-span-4 px-2 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                    />
                    <input
                      type="text"
                      value={tc.expectedOutput}
                      onChange={(e) =>
                        setTestCases(
                          testCases.map((t, i) =>
                            i === idx
                              ? { ...t, expectedOutput: e.target.value }
                              : t
                          )
                        )
                      }
                      placeholder="expected stdout"
                      className="col-span-4 px-2 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={tc.marks}
                      onChange={(e) =>
                        setTestCases(
                          testCases.map((t, i) =>
                            i === idx
                              ? { ...t, marks: Number(e.target.value) }
                              : t
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                    />
                    <label className="col-span-2 flex items-center justify-between gap-1 text-[11px]">
                      <span>Vis</span>
                      <input
                        type="checkbox"
                        checked={tc.visible}
                        onChange={(e) =>
                          setTestCases(
                            testCases.map((t, i) =>
                              i === idx
                                ? { ...t, visible: e.target.checked }
                                : t
                            )
                          )
                        }
                      />
                      {testCases.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setTestCases(testCases.filter((_, i) => i !== idx))
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && <p role="alert" className="text-rose-300 text-sm">{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="question-save-btn"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {initial ? "Save Changes" : "Add Question"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
