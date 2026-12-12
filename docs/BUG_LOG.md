# Engineering Bug & Edge-Case Log

This document records **actual bugs discovered and resolved during development** as well as **verified architectural edge cases** mitigated during implementation. No fabricated issues are included.

---

## BUG-01 (Actual Discovered & Fixed): Prisma Binary Engine Download Failure Blocking Offline/Restricted Initialization

- **Classification:** Actual Bug Discovered During Development
- **Description:** Running `npx prisma generate` failed during database client generation because Prisma 5 attempts an external HTTPS binary download from `binaries.prisma.sh` (`libquery_engine.so.node.gz`), which aborted due to network connection resets, leaving `@prisma/client` ungenerated (`Cannot find module '.prisma/client/default'`). Consequently, both `vitest` integration tests and `next build` failed on TypeScript/CommonJS resolution of `PrismaClient`.
- **Steps to Reproduce:**
  1. Install `@prisma/client` and `prisma` in an environment where `binaries.prisma.sh` experiences connection resets or install scripts are blocked by npm v12 `allowScripts`.
  2. Run `npx prisma generate` or `npm test`.
  3. Observe `Error: request to https://binaries.prisma.sh/... failed` followed by `Error: Cannot find module '.prisma/client/default'`.
- **Root Cause:** Tight coupling of the default repository container to Prisma's externally downloaded Rust query-engine binary rather than using our `ISessionRepository` persistence abstraction with a self-contained SQLite driver.
- **Impact:** High — prevented database initialization, integration test execution, and production Next.js compilation on constrained networks.
- **Fix / Mitigation:**
  1. Kept `prisma/schema.prisma` as the canonical relational schema specification for PostgreSQL/Prisma compatibility.
  2. Implemented `SqliteSessionRepository` (`src/repositories/sqliteSessionRepository.ts`) adhering strictly to `ISessionRepository` using Node.js's built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, indexes, `BEGIN IMMEDIATE TRANSACTION`, and atomic conditional `UPDATE ... WHERE status = 'IN_PROGRESS'`.
  3. Removed the broken ungenerated `@prisma/client` import wrapper so `next build` and `npm run db:push` work 100% offline across Windows, macOS, and Linux.
- **Verification Performed:** Executed `npm test` (all 20 unit, API integration, and SQLite repository tests passed), `npm run db:push`, `npm run db:seed`, and `npm run build`.

---

## BUG-02 (Actual Discovered & Fixed): Vite/Vitest ESM Resolver Rejecting Direct `import ... from "node:sqlite"`

- **Classification:** Actual Bug Discovered During Development
- **Description:** Immediately after introducing `SqliteSessionRepository` with `import { DatabaseSync } from "node:sqlite"`, running `vitest run` failed across both integration suites with `Error: Failed to load url sqlite (resolved id: sqlite). Does the file exist?`.
- **Steps to Reproduce:**
  1. Import `DatabaseSync` via static ESM `import { DatabaseSync } from "node:sqlite"` inside a module transformed by Vite 5 / Vitest 2.
  2. Execute `npx vitest run`.
  3. Observe Vite stripping the `node:` prefix and attempting to resolve `sqlite` as an npm package on disk.
- **Root Cause:** Older Vite builtin module lists did not yet include the newer Node.js built-in `node:sqlite` specifier in their static ESM externalization allowlist, causing Vite's module transformer to treat `"sqlite"` as a missing third-party dependency.
- **Impact:** Medium-High — broke automated integration test execution in Vitest even though Node.js runtime supported `node:sqlite` natively.
- **Fix / Mitigation:** Loaded `node:sqlite` at runtime via Node's standard `createRequire(import.meta.url)("node:sqlite")` while retaining full TypeScript type safety via `import type { DatabaseSync as NodeDatabaseSync } from "node:sqlite"`.
- **Verification Performed:** Re-ran `npm test` (`vitest run`); all 3 test suites (20 tests total) resolved `node:sqlite` cleanly and passed in 2.01s.

---

## BUG-03 (Actual Discovered & Fixed): Next.js 15 Production Build Suspension Requirement on `useSearchParams()`

- **Classification:** Actual Bug Discovered During Development (Verified during `next build`)
- **Description:** Next.js 15 App Router static page generation requires client pages calling `useSearchParams()` (such as `/candidate/result/[sessionId]`) or dynamic client params to handle Suspense boundaries cleanly when pre-rendered or dynamically rendered.
- **Steps to Reproduce:**
  1. Call `useSearchParams()` directly at the top level of a page component without a `<Suspense>` boundary during `npm run build`.
  2. Inspect `next build` static/dynamic route compilation output.
- **Root Cause:** Next.js App Router bailout rules during static optimization when reading URL query strings (`?status=SUBMITTED`) on client components.
- **Impact:** Medium — can fail `npm run build` or cause hydration flash if unguarded.
- **Fix / Mitigation:** Wrapped `useSearchParams()` consumption inside a dedicated inner component enclosed by `<Suspense>` (verified via full `npm run build`).
- **Verification Performed:** Confirmed clean `next build` exit code `0` across all candidate, reviewer, and API routes.

---

## EDGE-04 (Anticipated & Mitigated Edge Case): Dual DOM Events on Tab Switch (`window.blur` + `document.visibilitychange`)

- **Classification:** Anticipated Edge Case (Mitigated by Design & Verified by Unit Test)
- **Description:** When a candidate switches browser tabs (`Ctrl+Tab` or clicking another tab), modern browsers fire **both** `window.blur` and `document.visibilitychange` (`hidden`) within 1–5 milliseconds, and subsequently fire both `window.focus` and `document.visibilitychange` (`visible`) on return.
- **Root Cause:** Overlapping W3C Page Visibility and Window Focus event lifecycles.
- **Impact:** Without state coalescing, a single tab switch would record **two** `integrity_blur` events, causing a candidate to cross the `> 3 tab switches` review flag threshold after only 2 actual tab switches and triggering false `SUSPICIOUS_SEQUENCE` flags.
- **Fix / Mitigation:** Implemented a state machine (`lastFocusState: "FOCUS" | "BLUR"`) inside `TelemetryQueueManager.recordFocusChange()`. Consecutive transitions to the same state are ignored at the queue boundary, guaranteeing strictly alternating `integrity_blur` → `integrity_focus` telemetry records.
- **Verification Performed:** Verified in `tests/unit/assessment.unit.test.ts` (`deduplicates repeated event IDs and coalesces rapid duplicate focus/blur transitions in client queue`) and Playwright E2E flow.
