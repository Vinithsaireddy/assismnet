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
4. Review and check both mandatory consent disclosures:
   - **Webcam / Periodic Visual Heartbeat Consent** (explicitly explains that 30-second synthetic placeholder snapshots are used—no covert camera capture).
   - **Screen, Window Focus & Clipboard Metadata Consent** (explicitly explains that paste character counts—never clipboard text—are recorded).
5. Click **Accept & Begin 15-Minute Assessment**.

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

## Step 3: Triggering Integrity Telemetry (1:00 – 1:25)

1. **Tab-Switch / Window Blur Telemetry (`integrity_blur` & `integrity_focus`):**
   - Switch to another browser tab (or click outside the browser window) for 2–3 seconds, then return to the assessment tab.
   - Repeat 3–4 times if you want to trigger the `> 3 tab switches` review indicator.
2. **Clipboard Metadata Telemetry (`clipboard_paste`):**
   - Copy any code snippet longer than 100 characters and paste (`Ctrl+V` / `Cmd+V`) into the editor.
   - Point out that only `{ characterCount, target: "code_editor", privacyRedacted: true }` is queued—zero raw clipboard text leaves the browser.
3. **Periodic Visual Heartbeat (`snapshot`):**
   - Every 30 seconds, notice the header indicator increment (`HB #1` → `HB #2`), enqueuing a synthetic snapshot heartbeat event via the batched `TelemetryQueueManager`.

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
