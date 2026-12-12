# SentinelEval — Proctored Technical Assessment Web Application

## Recruiter exams · Phases 1–4

Start with `npm ci`, `npm run db:push` and `npm run dev`. Sign in at `/recruiter/login` and choose Exams → Questions. See the [monitoring guide and test report](docs/exam-monitoring.md) for setup, browser limitations, risk weights, reviewer decisions, appeals and scheduled evidence deletion. New standard attempts at `/candidate/start` and invitations at `/exam/<examId>` share the same exam and monitoring pages. Inspect attempts at `/recruiter/evidence`. The separate workspace and screen-recording rules below apply to legacy sessions only.

## 1. Project Overview

**SentinelEval** is a full-stack proctored coding assessment platform built for technical engineering evaluations. Candidates register with mandatory proctoring disclosures, enter a locked 15-minute two-panel coding workspace supporting **Python 3**, **JavaScript (Node.js)**, and **Java 17**, and write code while privacy-first telemetry monitors tab focus transitions, clipboard paste metadata, and 30-second visual heartbeats.

An internal, authentication-protected **Reviewer Audit Console** allows engineering reviewers to search/filter candidate attempts, inspect submitted code safely, audit chronological integrity timelines, and evaluate human-review heuristics.

---

## 2. Key Features

- **Recruiter Exam & Question Management (Phase 1)**:
  - Role-based login (`/recruiter/login`) with `scrypt`-hashed passwords, account lockout, and `HttpOnly` sessions for `admin` and `recruiter` roles (`/recruiter/admin` for user provisioning and global audit logs).
  - Exam CRUD (`/recruiter/exams`, `/recruiter/exams/[examId]`): title, description, instructions, duration, start/end windows, percentage or absolute passing marks, optional negative marking, question/option shuffling, and per-exam proctoring thresholds (`src/config/proctoring.ts`).
  - Question bank supporting **MCQ (single correct)**, **MCQ (multiple correct with partial or all-or-nothing scoring)**, **Descriptive (rubric + max words)**, and **Coding (visible/hidden test cases, per-test marks, starter code)**.
  - Publishing & versioning guards: prevents publishing without questions or valid passing criteria; locks scoring/proctoring fields on published exams that already have attempts (with one-click **Clone to New Version**).
- **Assessment Dashboard & Grading (Phase 1)**:
  - Live candidate attempts table with time remaining, status, score/percent, pass/fail result, risk level, search/filtering/sorting, and formula-injection-safe **CSV export**.
  - Per-candidate attempt audit & grading (`/recruiter/attempts/[sessionId]`): auto-grades MCQs, provides manual grading UI with feedback notes for descriptive/coding responses, recomputes pass/fail, and records an immutable audit trail.
- **Candidate Exam Flow (Phase 1)**:
  - Public invite page (`/exam/[examId]`) showing exam instructions, proctoring disclosure, consent, camera/mic permissions, and a **pre-exam camera check** (lighting brightness/contrast + face visibility).
  - Multi-question workspace (`/exam/[examId]/attempt/[sessionId]`) with question navigator, debounced server autosave + `localStorage` disconnect recovery, authoritative countdown timer, and live camera PiP.
- **Candidate Onboarding & Compulsory Hardware Permissions (`UC-01`)**: Strict client + server Zod validation for name, email, and mandatory checkboxes, plus **compulsory live browser permissions** for **Camera (`getUserMedia`)** and **Screen Share (`getDisplayMedia`)** before the exam can start.
- **Continuous Live Webcam & Screen Monitoring**: Live picture-in-picture (PiP) webcam preview stays ON throughout the exam. If either camera or screen sharing disconnects mid-exam, a blocking modal locks the editor until both streams are re-enabled (or the candidate submits and exits).
- **Authoritative 15-Minute Server Lifecycle (`UC-04`)**: Backend timestamps (`startedAt`, `expiresAt`, `serverNow`) serve as the single source of truth. Browser refreshes or local system clock tampering cannot reset or extend the countdown. At `00:00`, the editor locks immediately and auto-submits the latest code within a documented 30-second network latency grace policy.
- **Strict Proctoring Rules & Privacy-Preserving Telemetry (`UC-02`, `UC-03`)**:
  - **3-Strike Tab Switch Auto-Submit**: Switching tabs or losing window focus triggers progressive warnings (`1/3`, `2/3`, `3/3` final warning). Exceeding 3 warnings (on the 4th tab switch) locks the editor and **automatically submits** the exam (`AUTO_VIOLATION`).
  - **Internal-Allowed / External-Blocked Copy-Paste**: Copying or cutting code from inside the candidate's own code editor and pasting it back inside the editor is allowed (`INTERNAL_EDITOR`). Any external paste or external drag-and-drop is **blocked** (`e.preventDefault()`), displays an immediate warning banner, and records redacted metadata (`{ characterCount, blocked: true, pasteSource: "EXTERNAL_BLOCKED" }`) without ever storing raw clipboard text.
  - **Back-Navigation Lock**: Once the exam starts, browser Back navigation (`popstate`) is locked; attempting to navigate back opens a modal requiring the candidate to either continue the exam or submit the exam to leave.
  - **Periodic 30-Second Heartbeats**: Emits `snapshot` heartbeats every 30 seconds recording live camera & screen stream health (`Cam: ON • Screen: ON`).
- **Resilient Offline Telemetry Queue & Auto-Submit Recovery**: Client-side `TelemetryQueueManager` batches events, deduplicates via stable UUIDs, buffers to `localStorage` when offline, and flushes automatically on `window.online`. Failed auto-submissions preserve a local recovery payload with a visible retry banner and never falsely claim submission success before server confirmation.
- **Atomic Submission Idempotency (`UC-05`)**: Conditional SQL finalization (`WHERE id = ? AND status = 'IN_PROGRESS'`) guarantees concurrent double-clicks or simultaneous manual + auto-submissions finalize at most once (`200 OK` vs `409 Conflict`).
- **Automated Suspicious Activity Snapshot & Video Evidence Capture**:
  - **Phone Detection**: Real-time camera frame vision monitor (ML COCO-SSD hook + emissive display/bezel pixel cluster detector) automatically captures a watermarked JPEG snapshot and attaches it to the candidate's violation record (`PHONE_DETECTED`).
  - **Face & Camera Obstruction Detection**: Automatically captures snapshots when the candidate's face disappears (`FACE_MISSING`), multiple faces enter the frame (`MULTIPLE_FACES`), or the camera lens is covered/obstructed (`CAMERA_OBSTRUCTED`).
  - **Multiple Tab & Tab-Switch Evidence**: Detects concurrent tabs via `BroadcastChannel` and captures browser/screen evidence snapshots on every tab switch (`MULTIPLE_TAB_SWITCH`).
  - **> 5-Second Tab-Switching Screen Recording & Return Snapshot**: If the candidate stays away from the examination tab for more than 5 seconds, automatically records a short WebM screen-share clip (`PROLONGED_TAB_SWITCH_RECORDING`) via `MediaRecorder` and captures a live camera snapshot the moment they return (`PROLONGED_TAB_RETURN_SNAPSHOT`).
- **Protected Assessor Evidence Dashboard & Risk Alerts (`UC-06`)**:
  - **Risk Alerts**: Automatically computes candidate risk scores (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`) and highlights candidates with repeated suspicious activities in a prominent top-of-dashboard Risk Alert banner and one-click filter.
  - **Evidence Gallery**: Displays all captured snapshots (with full-resolution lightbox preview) and playable WebM screen recordings filtered by violation type, served exclusively through an assessor-authenticated media endpoint (`GET /api/reviewer/evidence/:evidenceId`) backed by private non-public storage (`prisma/evidence_store/`).

---

## 3. Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript 5 | Responsive candidate IDE workspace & reviewer dashboard |
| **Styling & Icons** | Tailwind CSS 3, Lucide React | Dark SaaS aesthetic, status badges, accessible contrast |
| **Backend API** | Next.js REST Route Handlers (`/api/*`) | Authoritative timing, token auth, telemetry ingestion |
| **Validation** | Zod | Strict schema & privacy validation on all inputs |
| **Database** | SQLite (`node:sqlite` + Prisma Schema spec) | Zero-external-daemon transactional relational persistence (`ISessionRepository` ready for PostgreSQL) |
| **Automated QA** | Vitest + Playwright | Unit tests, API & SQLite integration tests, full browser E2E test |

---

## 4. Architecture Overview

Business logic in `AssessmentService` (`src/services/assessmentService.ts`) depends strictly on the `ISessionRepository` interface (`src/repositories/interfaces.ts`), completely decoupling domain rules from SQLite/PostgreSQL storage details:

- `SqliteSessionRepository`: Production transactional SQLite persistence (`WAL` mode, foreign keys, atomic conditional updates).
- `InMemorySessionRepository`: Clean interchangeable in-memory repository for deterministic unit/API test isolation.

For sequence diagrams, lifecycle state machines, and PostgreSQL migration steps, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 5. Database Design

Defined canonically in [`prisma/schema.prisma`](prisma/schema.prisma) and initialized via `SqliteSessionRepository`:

- **`Candidate`**: `id` (PK), `name`, `email`, `createdAt` (indexed on `email`, `name`).
- **`AssessmentSession`**: `id` (PK), `candidateId` (FK), `sessionTokenHash` (Unique SHA-256 hash—never plaintext), `status` (`IN_PROGRESS` | `SUBMITTED` | `EXPIRED`), `startedAt`, `expiresAt`, `submittedAt`, `language`, `submittedCode`, `score`, `submissionSource` (`MANUAL` | `AUTO_EXPIRATION` | `SYSTEM_EXPIRATION`), `createdAt`, `updatedAt`.
- **`ConsentRecord`**: `id` (PK), `sessionId` (Unique FK), `webcamConsent`, `screenConsent`, `consentTimestamp`.
- **`IntegrityEvent`**: `id` (PK — stable client UUID for idempotent `INSERT OR IGNORE` deduplication), `sessionId` (FK), `eventType`, `clientTimestamp`, `serverTimestamp`, `metadata` (JSON), `createdAt`.

---

## 6. API Endpoint Documentation

### Candidate Endpoints

| Method | Endpoint | Purpose | Auth | Status Codes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/sessions/start` | Validate candidate + consents, create session & 256-bit token, stamp `startedAt` & `expiresAt` (+15m) | Public | `201`, `400`, `413` |
| `GET` | `/api/sessions/:id` | Fetch authoritative session status, `expiresAt`, `serverNow`, draft code, and problem statement | `x-session-token` header | `200`, `401`, `404` |
| `PATCH` | `/api/sessions/:id` | Save candidate draft code during active `IN_PROGRESS` window | `x-session-token` header | `200`, `400`, `401`, `409`, `410` |
| `POST` | `/api/sessions/events` | Ingest batched telemetry (`integrity_blur`, `integrity_focus`, `clipboard_paste`, `snapshot`, `phone_detected`, `face_missing`, `multiple_faces`, `camera_obstructed`, `prolonged_tab_away`) | `sessionToken` in body | `200`, `400`, `401`, `404`, `410` |
| `POST` | `/api/sessions/evidence` | Upload timestamped violation snapshot (`image/jpeg`) or screen recording (`video/webm`) linked to candidate session | `sessionToken` in body | `201`, `400`, `401`, `404`, `410`, `413` |
| `POST` | `/api/sessions/submit` | Atomically finalize code submission against authoritative server deadline & 30s grace policy | `sessionToken` in body | `200`, `400`, `401`, `404`, `409`, `410` |

### Reviewer / Assessor Endpoints (Protected)

| Method | Endpoint | Purpose | Auth | Status Codes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/reviewer/auth` | Verify `REVIEWER_PASSCODE` and issue `HttpOnly` HMAC reviewer session cookie | Passcode body | `200`, `401` |
| `DELETE`| `/api/reviewer/auth` | Sign out reviewer & clear auth cookie | Cookie | `200` |
| `GET` | `/api/reviewer/sessions` | List candidate sessions with `search`, `status`, `risk`, `highRisk`, and `sort` query params | `HttpOnly` Cookie or `Bearer <passcode>` | `200`, `401` |
| `GET` | `/api/reviewer/sessions/:id` | Retrieve full session audit: candidate info, risk score, evidence items, code, timeline, and flags | `HttpOnly` Cookie or `Bearer <passcode>` | `200`, `401`, `404` |
| `GET` | `/api/reviewer/evidence/:evidenceId` | Stream protected raw snapshot image or WebM video recording (`Cache-Control: private, no-store`) | `HttpOnly` Cookie or `Bearer <passcode>` | `200`, `401`, `404` |

---

## 7. Cross-Platform Prerequisites & Local Installation

Compatible with **Linux**, **macOS**, and **Windows** across Chrome, Edge, Firefox, and Safari.

### Requirements
- **Node.js**: `v22.5+` (tested on `v26.13.1`, includes native `node:sqlite`)
- **npm**: `v10+`

### 1. Install Dependencies

```bash
npm install
```

### 2. Environment Variable Configuration

Copy `.env.example` to `.env` (works identically on Linux/macOS/Windows):

```bash
# Linux / macOS
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Environment variables in `.env`:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `"file:./dev.db"` | Relative SQLite database file path (resolved portably inside `prisma/`) |
| `ADMIN_EMAIL` | `"admin@sentineleval.local"` | Initial admin account email (bootstrapped when `User` table is empty) |
| `ADMIN_PASSWORD` | `"Admin-Password-2026"` | Initial admin password (min 10 chars) |
| `REVIEWER_PASSCODE` | `"proctor-admin-2026"` | Legacy reviewer passcode protecting `/reviewer/*` (set `LEGACY_REVIEWER_PASSCODE_ENABLED="false"` to disable) |
| `ASSESSMENT_DURATION_SECONDS` | `"900"` | Authoritative assessment duration (900s = 15 minutes) |
| `SUBMISSION_GRACE_SECONDS` | `"30"` | Grace window for in-flight network latency on `00:00` auto-submit |
| `HEARTBEAT_INTERVAL_MS` | `"30000"` | Periodic synthetic visual snapshot interval (30 seconds) |
| `NEXT_PUBLIC_APP_URL` | `"http://localhost:3000"` | Local application base URL |

### 3. Database Initialization & Optional Demo Seed

```bash
# Initialize SQLite tables and indexes
npm run db:push

# (Optional) Seed 2 clearly labeled [DEMO] sessions for immediate Reviewer Dashboard inspection
npm run db:seed
```

---

## 8. Running, Building, and Testing Commands

### Development Server
```bash
npm run dev
```
- **Candidate Application**: `http://localhost:3000`
- **Candidate Onboarding**: `http://localhost:3000/candidate/start`
- **Reviewer Audit Dashboard**: `http://localhost:3000/reviewer/sessions` (Passcode: `proctor-admin-2026`)

### Production Build & Start
```bash
npm run build
npm run start
```

### Unit Tests (Vitest)
```bash
npm run test:unit
```

### Integration Tests (REST API + SQLite Persistence)
```bash
npm run test:integration
```

### Run All Unit & Integration Suites Together
```bash
npm test
```

### End-to-End Browser Tests (Playwright)
*(Note: Ensure `npm run build` has been run at least once before `npm run test:e2e`, as Playwright launches the production server on port `3100`. If Chrome/Chromium is not installed locally, run `npx playwright install chromium`.)*
```bash
npm run test:e2e
```

---

## 9. QA Documentation References

- **Manual & Exploratory Test Matrix (21 Scenarios)**: [`docs/TEST_MATRIX.md`](docs/TEST_MATRIX.md)
- **Actual Bug & Edge-Case Engineering Log**: [`docs/BUG_LOG.md`](docs/BUG_LOG.md)
- **System Architecture & Lifecycle Design**: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Two-Minute Live Demo Walkthrough**: [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md)

---

## 10. Security Considerations

- **Hashed Session Tokens**: Candidate session tokens are 256-bit cryptographically random hex values (`crypto.randomBytes(32)`). Only their SHA-256 digest (`sessionTokenHash`) is stored in SQLite, verified via `crypto.timingSafeEqual`.
- **Zero Token Leakage & IDOR Protection**: Candidate endpoints verify ownership via `x-session-token` / `sessionToken` (`401 Unauthorized` on mismatch). Reviewer endpoints never return `sessionToken` or `sessionTokenHash`.
- **Reviewer Route Protection**: Protected by constant-time passcode verification issuing an `HttpOnly`, `SameSite=Lax` HMAC session cookie (plus `Bearer` header support for API clients).
- **Bounded Payloads & Safe Rendering**: Request bodies are capped at `250 KB` (`413 Payload Too Large`) and code submissions at `100 KB`. Submitted code is rendered exclusively as React text nodes inside `<code>` elements—never via `dangerouslySetInnerHTML`, neutralizing XSS payloads.
- **Privacy Enforcement**: Clipboard telemetry drops raw text in the browser and rejects forbidden raw-text keys at the backend Zod schema boundary.

---

## 11. Known Limitations

1. **Simplified Demo Reviewer Auth**: Reviewer access uses a shared environment-configured passcode (`REVIEWER_PASSCODE`) exchanging for an `HttpOnly` HMAC cookie. Production deployments should replace this with enterprise SSO (OIDC / OAuth 2.0) and per-reviewer RBAC audit logs.
2. **Code Recorded Without Sandboxed Execution**: Per specification, submitted Python/JavaScript/Java solutions are saved for human engineering review and are **not** compiled or executed on the server (avoiding untrusted RCE risks within a 5-hour scope).
3. **Synthetic Visual Heartbeats**: Periodic 30-second `snapshot` events emit disclosed synthetic heartbeat metadata rather than streaming real webcam JPEG frames to object storage.
4. **Passive Expiration Sweep**: Overdue abandoned sessions are swept lazily whenever candidate or reviewer endpoints are queried; high-scale production systems would pair this with an external cron worker.

---

## 12. AI Tooling Disclosure

Generative AI (Google Antigravity / Gemini) was used during the development of this project in compliance with the assignment guidelines:

- **How AI Assisted**: Assisted with initial Next.js + TypeScript + SQLite repository scaffolding, drafting clean separation between `ISessionRepository` and `AssessmentService`, generating boilerplate Tailwind UI layouts for the two-panel workspace and reviewer audit timeline, authoring Vitest unit/integration test cases and Playwright E2E test assertions, debugging the `node:sqlite` Vite ESM resolution issue (`BUG-02`), and structuring Markdown documentation.
- **Engineering Verification & Ownership**: Every architectural decision, security control (SHA-256 token hashing, constant-time comparisons, atomic SQL conditional updates, strict clipboard redaction), test assertion, and build artifact was executed and verified directly against the running application. No unverified features or fabricated test outputs are claimed.
