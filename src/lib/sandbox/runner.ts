import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CodingLanguage, CodingTestCase } from "@/types/exam";

export interface TestCaseRunResult {
  testCaseId: string;
  visible: boolean;
  passed: boolean;
  marksAwarded: number;
  maxMarks: number;
  expectedOutput?: string;
  actualOutput: string;
  stderr: string;
  timedOut: boolean;
  runtimeMs: number;
}

export interface SandboxExecutionResult {
  supported: boolean;
  reason?: string;
  results: TestCaseRunResult[];
  passedCount: number;
  totalCount: number;
  awardedMarks: number;
  maxMarks: number;
}

const MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_TIMEOUT_MS = 5000;

function normalizeOutput(s: string): string {
  return s
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

function runSingleProcess(
  command: string,
  args: string[],
  stdinData: string,
  cwd: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string; exitCode: number | null; timedOut: boolean; runtimeMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    // Minimal environment: strip all application secrets, DB URLs, passcodes, etc.
    const safeEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      PATH: "/usr/local/bin:/usr/bin:/bin",
      HOME: cwd,
      TMPDIR: cwd,
      PYTHONDONTWRITEBYTECODE: "1",
      NODE_OPTIONS: "--max-old-space-size=128",
    };

    const child = spawn(command, args, {
      cwd,
      env: safeEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        exitCode,
        timedOut,
        runtimeMs: Date.now() - start,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      finish(null);
    }, Math.min(MAX_TIMEOUT_MS, Math.max(200, timeoutMs)));

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.toString("utf8").slice(0, MAX_OUTPUT_BYTES - stdout.length);
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += chunk.toString("utf8").slice(0, MAX_OUTPUT_BYTES - stderr.length);
      }
    });

    child.on("error", (err) => {
      stderr = err.message;
      finish(1);
    });

    child.on("close", (code) => {
      finish(code);
    });

    try {
      child.stdin.write(stdinData);
      child.stdin.end();
    } catch {
      // ignore broken pipe if process exited immediately
    }
  });
}

/**
 * Simple local subprocess sandbox for Python 3 and JavaScript (Node.js).
 * Runs candidate code in an ephemeral temp folder with sanitized env, memory cap,
 * output cap, and strict timeout. (For untrusted production workloads, swap in a
 * Docker/nsjail backend implementing the same contract.)
 */
export async function executeCodingTestCases(params: {
  language: CodingLanguage;
  code: string;
  testCases: CodingTestCase[];
  timeLimitMs?: number;
  includeHiddenOutput?: boolean;
}): Promise<SandboxExecutionResult> {
  const { language, code, testCases, timeLimitMs = 2000, includeHiddenOutput = false } = params;
  const maxMarks = Math.round(testCases.reduce((s, t) => s + t.marks, 0) * 100) / 100;

  if (!code.trim()) {
    return {
      supported: true,
      results: testCases.map((tc) => ({
        testCaseId: tc.id,
        visible: tc.visible,
        passed: false,
        marksAwarded: 0,
        maxMarks: tc.marks,
        ...(tc.visible || includeHiddenOutput ? { expectedOutput: tc.expectedOutput } : {}),
        actualOutput: "",
        stderr: "No code submitted",
        timedOut: false,
        runtimeMs: 0,
      })),
      passedCount: 0,
      totalCount: testCases.length,
      awardedMarks: 0,
      maxMarks,
    };
  }

  if (language !== "python" && language !== "javascript") {
    return {
      supported: false,
      reason: `Sandbox execution for ${language} is not available on this host (Python 3 and JavaScript are supported).`,
      results: [],
      passedCount: 0,
      totalCount: testCases.length,
      awardedMarks: 0,
      maxMarks,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sentineleval-run-"));
  const fileName = language === "python" ? "solution.py" : "solution.js";
  const filePath = path.join(tmpDir, fileName);

  try {
    fs.writeFileSync(filePath, code, "utf8");
    const cmd = language === "python" ? "python3" : process.execPath;
    const args = language === "python" ? ["-I", filePath] : [filePath];

    const results: TestCaseRunResult[] = [];
    for (const tc of testCases) {
      const run = await runSingleProcess(cmd, args, tc.input, tmpDir, timeLimitMs);
      const actualNorm = normalizeOutput(run.stdout);
      const expectedNorm = normalizeOutput(tc.expectedOutput);
      const passed = !run.timedOut && run.exitCode === 0 && actualNorm === expectedNorm;

      results.push({
        testCaseId: tc.id,
        visible: tc.visible,
        passed,
        marksAwarded: passed ? tc.marks : 0,
        maxMarks: tc.marks,
        ...(tc.visible || includeHiddenOutput ? { expectedOutput: tc.expectedOutput } : {}),
        actualOutput: tc.visible || includeHiddenOutput ? run.stdout.trim() : passed ? "(hidden passed)" : "(hidden failed)",
        stderr: run.timedOut ? `Time limit exceeded (${timeLimitMs}ms)` : run.stderr.trim().slice(0, 1000),
        timedOut: run.timedOut,
        runtimeMs: run.runtimeMs,
      });
    }

    const passedCount = results.filter((r) => r.passed).length;
    const awardedMarks =
      Math.round(results.reduce((s, r) => s + r.marksAwarded, 0) * 100) / 100;

    return {
      supported: true,
      results,
      passedCount,
      totalCount: testCases.length,
      awardedMarks,
      maxMarks,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
