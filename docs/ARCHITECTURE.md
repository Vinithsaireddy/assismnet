# Architecture Overview — SentinelEval Proctored Assessment Platform

## 1. Architectural Philosophy

SentinelEval is designed around **authoritative backend state**, **privacy-preserving client telemetry**, and **clean persistence separation**. Rather than trusting browser clocks or coupling business rules directly to ORM queries, the system is divided into four modular layers:

```mermaid
flowchart TD
    subgraph Client["Browser Client (Next.js App Router / React 19)"]
        UI_Cand["Candidate Workspace (/candidate/*)"]
        UI_Rev["Reviewer Audit Console (/reviewer/*)"]
        TQ["TelemetryQueueManager (Batching, Deduplication, Offline Cache)"]
        TimerUI["CountdownTimer (Server-Offset Corrected)"]
    end

    subgraph API["REST API Layer (/api/*)"]
        API_Start["POST /api/sessions/start"]
        API_State["GET/PATCH /api/sessions/:id"]
        API_Events["POST /api/sessions/events"]
        API_Submit["POST /api/sessions/submit"]
        API_RevAuth["POST/GET/DELETE /api/reviewer/auth"]
        API_Rev["GET /api/reviewer/sessions (and /:id)"]
    end

    subgraph Domain["Domain & Service Layer"]
        Svc["AssessmentService"]
        Val["Zod Validation & Privacy Schemas"]
        Deadline["Authoritative Deadline & Grace Evaluator"]
        Flags["Integrity Flag Heuristics Analyzer"]
        Auth["SHA-256 Token Hashing & Reviewer HMAC Guard"]
    end

    subgraph Persistence["Repository & Storage Layer"]
        RepoIf["ISessionRepository Interface"]
        PrismaRepo["PrismaSessionRepository (SQLite / PostgreSQL Ready)"]
        MemRepo["InMemorySessionRepository (Fast Test Isolation)"]
        DB[("SQLite Database via Prisma")]
    end

    UI_Cand --> TimerUI
    UI_Cand --> TQ
    UI_Cand --> API_Start
    UI_Cand --> API_State
    TQ --> API_Events
    UI_Cand --> API_Submit
    UI_Rev --> API_RevAuth
    UI_Rev --> API_Rev

    API_Start --> Svc
    API_State --> Svc
    API_Events --> Svc
    API_Submit --> Svc
    API_Rev --> Svc

    Svc --> Val
    Svc --> Deadline
    Svc --> Flags
    Svc --> Auth
    Svc --> RepoIf

    RepoIf <|.. PrismaRepo
    RepoIf <|.. MemRepo
    PrismaRepo --> DB
```

---

## 2. Authoritative Session Lifecycle & Timing

```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS: POST /api/sessions/start (Valid Input + Mandatory Consents)
    IN_PROGRESS --> SUBMITTED: Manual Submit (serverNow <= expiresAt)
    IN_PROGRESS --> EXPIRED: Auto-Expiration Submit (within 30s network grace)
    IN_PROGRESS --> EXPIRED: System Expiration Sweep (serverNow > expiresAt + 30s)
    SUBMITTED --> [*]
    EXPIRED --> [*]
```

### Timing Enforcement Rules
1. **Server Clock Source of Truth**: When `POST /api/sessions/start` runs, the backend stamps `startedAt = now` and `expiresAt = startedAt + 900s` (15 minutes).
2. **Client Clock Drift Compensation**: `GET /api/sessions/:id` returns both `expiresAt` and `serverNow`. `CountdownTimer` computes `serverOffsetMs = serverNow - Date.now()`, ensuring candidates cannot extend their timer by rolling back their OS clock or refreshing the browser.
3. **Grace Policy (`30s` Default)**: When the client countdown hits `00:00`, the editor locks immediately and dispatches an `AUTO_EXPIRATION` submission. Because real-world HTTP requests incur network transit latency right at `00:00`, the backend permits auto-submissions arriving up to `expiresAt + 30s` while marking the session status `EXPIRED`. Any submission arriving after `expiresAt + 30s` is rejected with `410 Gone`.
4. **Passive Background Sweep**: Every session state query and reviewer query invokes `sweepExpiredSessions()`, ensuring abandoned browser sessions transition cleanly from `IN_PROGRESS` to `EXPIRED` even if the candidate closes their laptop.

---

## 3. Atomic Idempotency & Failure Handling

- **Atomic Finalization**: `PrismaSessionRepository.atomicFinalizeSession` executes a single SQL conditional update (`UPDATE AssessmentSession SET status = ... WHERE id = ? AND status = 'IN_PROGRESS'`). If two concurrent requests (e.g., double-click or simultaneous manual + auto-submit) arrive together, exactly one sees `count === 1` (`200 OK`) and the second receives `count === 0` (`409 Conflict`).
- **Offline Auto-Submit Recovery**: If network connectivity drops when `00:00` triggers auto-submission, the client stores a recovery snapshot in `localStorage` (`proctor_pending_submit_<sessionId>`), displays an explicit warning banner with a **Retry Submission** button, and binds a `window.online` listener to re-submit automatically upon reconnection. Crucially, the UI never displays submission confirmation until the server responds `200` or `409`, and local recovery data never overrides an already finalized server status.

---

## 4. Telemetry Pipeline & Privacy Controls

1. **Focus Coalescing**: Browsers often emit both `window.blur` and `document.visibilitychange` within milliseconds when switching tabs. `TelemetryQueueManager` tracks current focus state (`FOCUS` vs `BLUR`) so rapid or dual DOM events produce clean, alternating `integrity_blur` and `integrity_focus` records.
2. **Strict Clipboard Privacy**: Paste listeners read `clipboardData.getData('text/plain').length` in memory, discard the string immediately, and emit `{ characterCount, target: "code_editor", privacyRedacted: true }`. Both the client builder and backend Zod schema (`telemetryEventItemSchema`) explicitly forbid raw text keys (`clipboardText`, `pastedText`, `rawText`).
3. **30-Second Synthetic Visual Heartbeat**: Rather than silently activating hardware webcams without verifiable capture pipelines, the workspace emits a clearly disclosed synthetic heartbeat (`snapshot`) every 30 seconds and displays a live `Proctoring Active (HB #N)` indicator in the header.
4. **Stable Event ID Deduplication**: Each event receives a UUID-backed ID (`blur_<uuid>`, `paste_<uuid>`, `snap_<uuid>`) used as the primary key in `IntegrityEvent`. Network retries that re-send a previously delivered batch skip already-persisted IDs without duplicating timeline entries.

---

## 5. Database Portability (SQLite to PostgreSQL)

All persistence access goes through `ISessionRepository` (`src/repositories/interfaces.ts`). Adopting PostgreSQL in production requires only:
1. Changing `provider = "sqlite"` to `provider = "postgresql"` in `prisma/schema.prisma`.
2. Pointing `DATABASE_URL` to a PostgreSQL connection string and running `npx prisma migrate deploy`.
No changes are needed in `AssessmentService`, API routes, or React components.
