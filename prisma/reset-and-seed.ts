import fs from "node:fs";
import path from "node:path";
import {
  getSqliteDatabase,
  SqliteSessionRepository,
} from "../src/repositories/sqliteSessionRepository";
import { AccessRepository } from "../src/repositories/accessRepository";
import { ExamRepository } from "../src/repositories/examRepository";
import { AccessService } from "../src/services/accessService";
import { ExamService } from "../src/services/examService";
import type { Actor } from "../src/types/exam";

function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = val;
  }
}

async function main() {
  loadEnvFile();

  const prismaDir = path.resolve(process.cwd(), "prisma");
  const dbFiles = ["dev.db", "dev.db-wal", "dev.db-shm"];
  for (const f of dbFiles) {
    const full = path.join(prismaDir, f);
    if (fs.existsSync(full)) fs.rmSync(full, { force: true });
  }

  const evidenceDir = path.join(prismaDir, "evidence_store");
  if (fs.existsSync(evidenceDir)) {
    fs.rmSync(evidenceDir, { recursive: true, force: true });
  }

  // Initialize fresh database + migrations
  const db = getSqliteDatabase();
  const sessionRepo = new SqliteSessionRepository();
  const access = new AccessService(new AccessRepository(db));
  const exams = new ExamService(new ExamRepository(db), sessionRepo, access);

  const adminEmail = process.env.ADMIN_EMAIL || "admin@sentineleval.local";
  const adminPassword = process.env.ADMIN_PASSWORD || "Admin-Password-2026";
  process.env.ADMIN_EMAIL = adminEmail;
  process.env.ADMIN_PASSWORD = adminPassword;

  access.bootstrapAdminFromEnv();
  const login = access.login(adminEmail, adminPassword);
  const admin: Actor = login.user;

  const baseProctoring = {
    cameraRequired: true,
    micRequired: false,
    screenShareRequired: false,
    fullscreenRequired: true,
    tabSwitch: { enabled: true, maxViolations: 3, autoSubmit: false },
    clipboard: { blockExternalPaste: true, blockRightClick: false },
    face: { enabled: true, sustainedSeconds: 5 },
    gaze: { enabled: true, sustainedSeconds: 8 },
    phone: { enabled: true, lowThreshold: 0.4, highThreshold: 0.75, sustainedSeconds: 3 },
    retentionDays: 30,
  };

  // ------------------------------------------------------------------
  // 1. Single-Choice MCQ Exam
  // ------------------------------------------------------------------
  const singleExam = exams.createExam(admin, {
    title: "Web & API Fundamentals (Single-Choice MCQ)",
    description: "Single-correct multiple choice questions covering HTTP, REST, and browser security.",
    instructions: "Select the single best answer for each question. No negative marking.",
    durationMinutes: 15,
    passingType: "PERCENT",
    passingValue: 60,
    negativeMarking: false,
    shuffleQuestions: false,
    shuffleOptions: true,
    proctoring: baseProctoring,
  });

  exams.addQuestion(admin, singleExam.id, {
    type: "MCQ_SINGLE",
    prompt: "Which HTTP status code indicates that a new resource was successfully created?",
    marks: 4,
    difficulty: "EASY",
    tags: ["http", "rest"],
    explanation: "201 Created is returned when a POST/PUT request creates a new resource.",
    config: {
      options: [
        { id: "a", text: "200 OK", isCorrect: false },
        { id: "b", text: "201 Created", isCorrect: true },
        { id: "c", text: "204 No Content", isCorrect: false },
        { id: "d", text: "409 Conflict", isCorrect: false },
      ],
    },
  });

  exams.addQuestion(admin, singleExam.id, {
    type: "MCQ_SINGLE",
    prompt: "Which cookie attribute prevents client-side JavaScript from reading a session cookie?",
    marks: 4,
    difficulty: "EASY",
    tags: ["security", "cookies"],
    explanation: "HttpOnly blocks document.cookie access, mitigating XSS session theft.",
    config: {
      options: [
        { id: "a", text: "SameSite=None", isCorrect: false },
        { id: "b", text: "Max-Age", isCorrect: false },
        { id: "c", text: "HttpOnly", isCorrect: true },
        { id: "d", text: "Path=/", isCorrect: false },
      ],
    },
  });

  exams.addQuestion(admin, singleExam.id, {
    type: "MCQ_SINGLE",
    prompt: "Which SQL clause guarantees an atomic conditional update only when status is still IN_PROGRESS?",
    marks: 4,
    difficulty: "MEDIUM",
    tags: ["sql", "concurrency"],
    explanation: "Putting status = 'IN_PROGRESS' in the WHERE clause makes the check-and-update atomic.",
    config: {
      options: [
        { id: "a", text: "ORDER BY status", isCorrect: false },
        { id: "b", text: "GROUP BY status", isCorrect: false },
        { id: "c", text: "WHERE id = ? AND status = 'IN_PROGRESS'", isCorrect: true },
        { id: "d", text: "HAVING status = 'IN_PROGRESS'", isCorrect: false },
      ],
    },
  });
  exams.publishExam(admin, singleExam.id);

  // ------------------------------------------------------------------
  // 2. Multiple-Choice MCQ Exam
  // ------------------------------------------------------------------
  const multiExam = exams.createExam(admin, {
    title: "Cloud & Security Engineering (Multiple-Choice MCQ)",
    description: "Multi-select assessment with both partial and all-or-nothing scoring.",
    instructions: "Each question has MORE THAN ONE correct answer. Read carefully before selecting.",
    durationMinutes: 15,
    passingType: "PERCENT",
    passingValue: 60,
    negativeMarking: false,
    shuffleQuestions: false,
    shuffleOptions: true,
    proctoring: baseProctoring,
  });

  exams.addQuestion(admin, multiExam.id, {
    type: "MCQ_MULTI",
    prompt: "Which of the following HTTP methods are defined as idempotent by RFC 9110? (Partial scoring)",
    marks: 5,
    difficulty: "MEDIUM",
    tags: ["http", "api"],
    explanation: "GET, PUT, and DELETE are idempotent; POST is not.",
    config: {
      scoring: "PARTIAL",
      options: [
        { id: "a", text: "GET", isCorrect: true },
        { id: "b", text: "POST", isCorrect: false },
        { id: "c", text: "PUT", isCorrect: true },
        { id: "d", text: "DELETE", isCorrect: true },
      ],
    },
  });

  exams.addQuestion(admin, multiExam.id, {
    type: "MCQ_MULTI",
    prompt: "Which practices help protect stored passwords and session tokens? (Partial scoring)",
    marks: 5,
    difficulty: "EASY",
    tags: ["security", "auth"],
    explanation: "Per-user salts with scrypt/Argon2 and constant-time comparison protect credentials.",
    config: {
      scoring: "PARTIAL",
      options: [
        { id: "a", text: "Hashing passwords with scrypt or Argon2 and a unique salt", isCorrect: true },
        { id: "b", text: "Storing plaintext tokens in the database for fast lookup", isCorrect: false },
        { id: "c", text: "Using timing-safe comparison when verifying hashes", isCorrect: true },
        { id: "d", text: "Logging raw bearer tokens for debugging", isCorrect: false },
      ],
    },
  });

  exams.addQuestion(admin, multiExam.id, {
    type: "MCQ_MULTI",
    prompt: "Which statements are true about SQLite WAL (Write-Ahead Logging) mode? (All-or-nothing)",
    marks: 5,
    difficulty: "MEDIUM",
    tags: ["sqlite", "databases"],
    explanation: "WAL allows concurrent readers with a writer and writes changes to a -wal file.",
    config: {
      scoring: "ALL_OR_NOTHING",
      options: [
        { id: "a", text: "Readers do not block writers and writers do not block readers", isCorrect: true },
        { id: "b", text: "WAL removes the need for transactions", isCorrect: false },
        { id: "c", text: "Changes are appended to a separate -wal file before checkpointing", isCorrect: true },
        { id: "d", text: "WAL disables foreign key constraints permanently", isCorrect: false },
      ],
    },
  });
  exams.publishExam(admin, multiExam.id);

  // ------------------------------------------------------------------
  // 3. Coding Exam (with Visible + Hidden Test Cases & Sandbox Runner)
  // ------------------------------------------------------------------
  const codingExam = exams.createExam(admin, {
    title: "Algorithmic Coding Assessment (Sandbox Auto-Graded)",
    description: "Two hands-on coding problems with live sample tests and hidden auto-graded test cases.",
    instructions: "Read from standard input (stdin) and print the exact result to standard output (stdout). Click 'Run Sample Tests' to test your solution before submitting.",
    durationMinutes: 30,
    passingType: "PERCENT",
    passingValue: 50,
    negativeMarking: false,
    shuffleQuestions: false,
    shuffleOptions: false,
    proctoring: baseProctoring,
  });

  exams.addQuestion(admin, codingExam.id, {
    type: "CODING",
    prompt:
      "Sum of Even Numbers\n\nGiven a single line of space-separated integers on stdin, print the sum of all EVEN integers.\nIf there are no even numbers, print 0.\n\nExample Input:\n1 2 3 4 5 6\nExample Output:\n12",
    marks: 10,
    difficulty: "EASY",
    tags: ["arrays", "python", "javascript"],
    explanation: "Filter numbers where n % 2 == 0 and sum them.",
    config: {
      languages: ["python", "javascript"],
      timeLimitMs: 2000,
      memoryLimitMb: 128,
      starterCode: {
        python: `import sys

def solve():
    nums = list(map(int, sys.stdin.read().split()))
    # TODO: Compute and print the sum of all even numbers
    pass

if __name__ == "__main__":
    solve()
`,
        javascript: `const fs = require("fs");

function solve() {
  const input = fs.readFileSync(0, "utf8").trim();
  const nums = input ? input.split(/\\s+/).map(Number) : [];
  // TODO: Compute and print the sum of all even numbers
}

solve();
`,
      },
      testCases: [
        { id: "sample_1", input: "1 2 3 4 5 6\n", expectedOutput: "12", visible: true, marks: 2 },
        { id: "sample_2", input: "1 3 5 7\n", expectedOutput: "0", visible: true, marks: 2 },
        { id: "hidden_negatives", input: "-4 -3 2 10 9\n", expectedOutput: "8", visible: false, marks: 3 },
        { id: "hidden_large", input: "100 201 300 400 501\n", expectedOutput: "800", visible: false, marks: 3 },
      ],
    },
  });

  exams.addQuestion(admin, codingExam.id, {
    type: "CODING",
    prompt:
      "Valid Palindrome\n\nGiven a single line string on stdin, print `true` if it is a palindrome after converting to lowercase and removing all non-alphanumeric characters; otherwise print `false`.\n\nExample Input:\nA man, a plan, a canal: Panama\nExample Output:\ntrue",
    marks: 10,
    difficulty: "MEDIUM",
    tags: ["strings", "two-pointers"],
    explanation: "Strip non-alphanumeric characters, lowercase, and compare with reverse.",
    config: {
      languages: ["python", "javascript"],
      timeLimitMs: 2000,
      memoryLimitMb: 128,
      starterCode: {
        python: `import sys

def solve():
    text = sys.stdin.read().strip()
    # TODO: Print "true" if text is a valid palindrome, otherwise "false"
    pass

if __name__ == "__main__":
    solve()
`,
        javascript: `const fs = require("fs");

function solve() {
  const text = fs.readFileSync(0, "utf8").trim();
  // TODO: Print "true" if text is a valid palindrome, otherwise "false"
}

solve();
`,
      },
      testCases: [
        { id: "sample_1", input: "A man, a plan, a canal: Panama\n", expectedOutput: "true", visible: true, marks: 2 },
        { id: "sample_2", input: "race a car\n", expectedOutput: "false", visible: true, marks: 2 },
        { id: "hidden_digits", input: "12321\n", expectedOutput: "true", visible: false, marks: 3 },
        { id: "hidden_mixed", input: "No 'x' in Nixon!\n", expectedOutput: "true", visible: false, marks: 3 },
      ],
    },
  });
  exams.publishExam(admin, codingExam.id);

  // ------------------------------------------------------------------
  // 4. Mixed Exam (Single MCQ + Multi MCQ + Descriptive + Coding)
  // ------------------------------------------------------------------
  const mixedExam = exams.createExam(admin, {
    title: "Full-Stack Engineer Mixed Assessment (All Question Types)",
    description: "Comprehensive exam combining single-choice MCQ, multi-select MCQ, descriptive architecture, and auto-graded coding.",
    instructions: "Complete all 4 sections. MCQs and Coding are auto-graded; Descriptive is reviewed by an assessor.",
    durationMinutes: 30,
    passingType: "PERCENT",
    passingValue: 60,
    negativeMarking: false,
    shuffleQuestions: false,
    shuffleOptions: false,
    proctoring: baseProctoring,
  });

  exams.addQuestion(admin, mixedExam.id, {
    type: "MCQ_SINGLE",
    prompt: "What is the average time complexity of looking up a key in a hash table?",
    marks: 4,
    difficulty: "EASY",
    tags: ["data-structures"],
    explanation: "Hash tables provide O(1) amortized lookup.",
    config: {
      options: [
        { id: "a", text: "O(1)", isCorrect: true },
        { id: "b", text: "O(log n)", isCorrect: false },
        { id: "c", text: "O(n)", isCorrect: false },
        { id: "d", text: "O(n log n)", isCorrect: false },
      ],
    },
  });

  exams.addQuestion(admin, mixedExam.id, {
    type: "MCQ_MULTI",
    prompt: "Which HTTP headers improve web application security? (Partial scoring)",
    marks: 4,
    difficulty: "MEDIUM",
    tags: ["security", "http"],
    explanation: "Content-Security-Policy and X-Content-Type-Options harden browsers against XSS and MIME sniffing.",
    config: {
      scoring: "PARTIAL",
      options: [
        { id: "a", text: "Content-Security-Policy", isCorrect: true },
        { id: "b", text: "X-Content-Type-Options: nosniff", isCorrect: true },
        { id: "c", text: "X-Powered-By: Express", isCorrect: false },
        { id: "d", text: "Server: Apache/2.4", isCorrect: false },
      ],
    },
  });

  exams.addQuestion(admin, mixedExam.id, {
    type: "DESCRIPTIVE",
    prompt: "Briefly explain how you would prevent a candidate from submitting an exam twice when clicking Submit rapidly.",
    marks: 6,
    difficulty: "MEDIUM",
    tags: ["system-design", "idempotency"],
    explanation: "Combine client-side button locking with an atomic server-side conditional UPDATE (WHERE status='IN_PROGRESS') returning 409 Conflict on duplicates.",
    config: {
      rubric: "Award 3 marks for mentioning atomic DB state transition / idempotency key, 2 marks for 409 Conflict handling, 1 mark for UI double-click disable.",
      maxWords: 200,
    },
  });

  exams.addQuestion(admin, mixedExam.id, {
    type: "CODING",
    prompt:
      "Divisible Count\n\nGiven an integer N on stdin (1 <= N <= 100000), print how many integers from 1 to N (inclusive) are divisible by 3 OR 5.\n\nExample Input:\n10\nExample Output:\n5\n(Explanation: 3, 5, 6, 9, 10)",
    marks: 6,
    difficulty: "EASY",
    tags: ["math", "coding"],
    explanation: "Count i in 1..N where i % 3 == 0 or i % 5 == 0.",
    config: {
      languages: ["python", "javascript"],
      timeLimitMs: 2000,
      memoryLimitMb: 128,
      starterCode: {
        python: `import sys

def solve():
    n = int(sys.stdin.read().strip())
    # TODO: Count and print how many integers in 1..n are divisible by 3 or 5
    pass

if __name__ == "__main__":
    solve()
`,
        javascript: `const fs = require("fs");

function solve() {
  const n = Number(fs.readFileSync(0, "utf8").trim());
  // TODO: Count and print how many integers in 1..n are divisible by 3 or 5
}

solve();
`,
      },
      testCases: [
        { id: "sample_1", input: "10\n", expectedOutput: "5", visible: true, marks: 1 },
        { id: "sample_2", input: "15\n", expectedOutput: "7", visible: true, marks: 1 },
        { id: "hidden_100", input: "100\n", expectedOutput: "47", visible: false, marks: 2 },
        { id: "hidden_1000", input: "1000\n", expectedOutput: "467", visible: false, marks: 2 },
      ],
    },
  });
  exams.publishExam(admin, mixedExam.id);

  console.log("\n=== DATABASE RESET & SEED COMPLETE ===");
  console.log(`Admin Email:    ${adminEmail}`);
  console.log(`Admin Password: ${adminPassword}`);
  console.log(`Admin Login:    http://localhost:3000/recruiter/login`);
  console.log("\nPublished Sample Exams:");
  console.log(`1. [Single MCQ]   ${singleExam.title} -> /exam/${singleExam.id}`);
  console.log(`2. [Multi MCQ]    ${multiExam.title} -> /exam/${multiExam.id}`);
  console.log(`3. [Coding]       ${codingExam.title} -> /exam/${codingExam.id}`);
  console.log(`4. [Mixed All]    ${mixedExam.title} -> /exam/${mixedExam.id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
