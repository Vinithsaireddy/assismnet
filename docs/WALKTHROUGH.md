# SentinelEval — Two-Minute Demonstration Walkthrough

This walkthrough outlines a crisp, reproducible **2-minute live demonstration** of the SentinelEval Proctored Assessment Platform covering all candidate, telemetry, timing, and reviewer audit workflows.

---

## Pre-Flight Setup (15 Seconds)

Start the local server (with optional `[DEMO]` seed sessions preloaded):

```bash
npm run db:push
npm run db:seed
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Step 1: Candidate Onboarding & Mandatory Consent (0:00 – 0:25)

1. From the landing page (`http://localhost:3000`), click **Enter Candidate Onboarding** (`/candidate/start`).
2. **Validation Check:** Click **Accept & Begin 15-Minute Assessment** with blank fields. Point out that validation immediately prevents session creation and **does not initialize the countdown timer**.
3. Fill in:
   - **Candidate Full Name:** `Kiran Rao`
   - **Candidate Email Address:** `kiran.rao@example.com`
4. **Compulsory Hardware Verification:**
   - Click **Grant Camera Permission** (triggers live browser webcam stream and displays live preview).
   - Click **Grant Screen Share** (triggers browser screen-sharing prompt and verifies live screen track).
   - Note that attempting to proceed without granting both permissions is strictly blocked.
5. Check both mandatory proctoring rules & consent checkboxes and click **Accept & Begin 15-Minute Proctored Exam**.

---

## Step 2: Assessment Workspace, Countdown Timer & Code Editing (0:25 – 1:00)

1. Observe the two-panel IDE workspace (`/candidate/assessment/[sessionId]`):
   - **Left Panel:** Complete specification for *Sliding Window API Request Throttler* (problem statement, input/output formats, constraints, sample input/output, and step-by-step explanation).
   - **Right Panel:** Line-numbered syntax-friendly editor with `Tab` indentation support and language switcher (**Python 3**, **JavaScript (Node.js)**, **Java 17**).
2. **Authoritative Countdown Timer:**
   - Observe the `15:00` (`MM:SS`) countdown ticking down in the top bar alongside the live green **Proctoring Active (HB #1)** badge.
   - Press `F5` / Refresh the browser: point out that the timer recalculates against the backend `expiresAt` deadline (compensated by `serverNow` offset) and **never resets to 15:00**, while your code draft remains intact.
3. Switch languages from Python 3 to JavaScript or edit your solution directly in the editor.

---

## Step 3: Triggering Strict Proctoring Rules & Telemetry (1:00 – 1:25)

1. **Always-On Live Camera & Screen Guard:**
   - Point out the live picture-in-picture webcam feed (`REC`) in the bottom-right corner and `Cam: ON • Screen: ON` in the header. Stopping either stream immediately locks the editor behind a reconnect modal.
2. **Internal vs. External Copy-Paste Enforcement (`clipboard_paste`):**
   - Copy a line inside the code editor and paste it inside the editor — it pastes normally (`INTERNAL_EDITOR`).
   - Copy text from an external app/website and press `Ctrl+V` / `Cmd+V` in the editor — the paste is **blocked**, a red warning banner appears, and only `{ characterCount, blocked: true, pasteSource: "EXTERNAL_BLOCKED" }` is logged.
3. **Browser Back-Navigation Lock:**
   - Click the browser **Back** button — navigation is blocked and a modal explains that leaving requires submitting the exam first.
4. **3-Strike Tab-Switch Limit & Auto-Submit (`integrity_blur` & `integrity_focus`):**
   - Switch tabs up to 3 times to observe progressive warnings (`1/3`, `2/3`, `3/3 Final Warning`). If switched a 4th time, the workspace locks and **auto-submits** immediately (`AUTO_VIOLATION`).

---

## Step 4: Manual Submission & Idempotency Locking (1:25 – 1:35)

1. Click **Submit Code** in the top-right header.
2. The client flushes pending queued telemetry, calls `POST /api/sessions/submit`, waits for authoritative backend confirmation (`200 OK`), locks the session atomically, and redirects to `/candidate/result/[sessionId]?status=SUBMITTED`.
3. *(Optional Expiration Note)*: If left until `00:00`, the editor disables immediately, automatically submits the latest code (`AUTO_EXPIRATION`), marks the session `EXPIRED`, and caches a local retry copy if offline.

---

## Step 5: Reviewer Dashboard & Detailed Session Audit (1:35 – 2:00)

1. Navigate to `http://localhost:3000/reviewer/sessions` (or click **Reviewer Portal** from `/`).
2. **Authentication Gate:** Enter the demo reviewer passcode `proctor-admin-2026` and click **Unlock Audit Dashboard**.
3. **Candidate Roster (`/reviewer/sessions`):**
   - Inspect summary KPI cards (*Matching Attempts*, *Completed Submissions*, *Attempts with Review Flags*).
   - Filter by status (`Submitted` / `Expired` / `In-Progress`), sort by date, or type `kiran.rao@example.com` into the search bar.
   - Notice the pre-seeded `[DEMO] Arjun Mehta` (clean submission) and `[DEMO] Elena Rostova` (flagged auto-expired attempt) alongside your live `Kiran Rao` attempt.
4. **Detailed Session Audit (`/reviewer/sessions/[id]`):**
   - Click **View Audit** on `Kiran Rao` (or `[DEMO] Elena Rostova`).
   - **Candidate Metadata & Consent:** Shows start time, authoritative deadline, submission timestamp, and verified consent status (without ever exposing session tokens).
   - **Integrity Summary & Flags:** Displays counts for Blur, Focus, Clipboard Pastes, Visual Heartbeats, and human-review flag cards (e.g., *Large External Code Paste Detected* for pastes > 100 chars, *Frequent Tab / Window Switches* for > 3 blurs) alongside the disclaimer that flags are review indicators, not automatic proof of misconduct.
   - **Submitted Code & Chronological Timeline:** Inspect the line-numbered submitted code side-by-side with the chronological visual timeline showing exact timestamps and redacted metadata for every `snapshot`, `integrity_blur`, `integrity_focus`, and `clipboard_paste` event.
