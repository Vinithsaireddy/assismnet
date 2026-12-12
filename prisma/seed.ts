import crypto from "crypto";
import { hashSessionToken } from "../src/lib/auth/token";
import { SqliteSessionRepository } from "../src/repositories/sqliteSessionRepository";

async function main() {
  console.log("[DEV SEED] Initializing SQLite database and seeding clearly labeled demo sessions...");
  const repo = new SqliteSessionRepository();

  const now = new Date();
  const twentyMinsAgo = new Date(now.getTime() - 20 * 60 * 1000);
  const fiveMinsAgo = new Date(now.getTime() - 5 * 60 * 1000);

  // Demo Session 1: Clean completed submission
  const token1 = crypto.randomBytes(32).toString("hex");
  const s1 = await repo.createSessionWithConsent({
    candidateName: "[DEMO] Arjun Mehta",
    candidateEmail: "demo.arjun@example.com",
    sessionTokenHash: hashSessionToken(token1),
    startedAt: twentyMinsAgo,
    expiresAt: fiveMinsAgo,
    webcamConsent: true,
    screenConsent: true,
    defaultLanguage: "python",
  });

  await repo.insertTelemetryEvents([
    {
      id: `demo_snap_1_${crypto.randomUUID()}`,
      sessionId: s1.id,
      eventType: "snapshot",
      clientTimestamp: new Date(twentyMinsAgo.getTime() + 30_000),
      serverTimestamp: new Date(twentyMinsAgo.getTime() + 30_200),
      metadata: JSON.stringify({
        snapshotType: "synthetic_canvas_heartbeat",
        sequenceNumber: 1,
        activeLanguage: "python",
      }),
    },
    {
      id: `demo_blur_1_${crypto.randomUUID()}`,
      sessionId: s1.id,
      eventType: "integrity_blur",
      clientTimestamp: new Date(twentyMinsAgo.getTime() + 120_000),
      serverTimestamp: new Date(twentyMinsAgo.getTime() + 120_300),
      metadata: JSON.stringify({
        triggerSource: "document.visibilitychange",
        visibilityState: "hidden",
      }),
    },
    {
      id: `demo_focus_1_${crypto.randomUUID()}`,
      sessionId: s1.id,
      eventType: "integrity_focus",
      clientTimestamp: new Date(twentyMinsAgo.getTime() + 128_000),
      serverTimestamp: new Date(twentyMinsAgo.getTime() + 128_200),
      metadata: JSON.stringify({
        triggerSource: "document.visibilitychange",
        visibilityState: "visible",
      }),
    },
  ]);

  await repo.atomicFinalizeSession({
    sessionId: s1.id,
    finalStatus: "SUBMITTED",
    language: "python",
    submittedAt: new Date(twentyMinsAgo.getTime() + 11 * 60 * 1000),
    submissionSource: "MANUAL",
    submittedCode: `from collections import defaultdict, deque
from typing import List, Tuple

def evaluate_requests(
    requests: List[Tuple[str, int]],
    max_requests: int,
    window_seconds: int
) -> List[bool]:
    windows = defaultdict(deque)
    results = []
    for user_id, ts in requests:
        q = windows[user_id]
        cutoff = ts - window_seconds + 1
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) < max_requests:
            q.append(ts)
            results.append(True)
        else:
            results.append(False)
    return results
`,
  });

  // Demo Session 2: Flagged attempt (4 tab switches + large paste > 100 chars)
  const token2 = crypto.randomBytes(32).toString("hex");
  const s2 = await repo.createSessionWithConsent({
    candidateName: "[DEMO] Elena Rostova",
    candidateEmail: "demo.elena@example.com",
    sessionTokenHash: hashSessionToken(token2),
    startedAt: twentyMinsAgo,
    expiresAt: fiveMinsAgo,
    webcamConsent: true,
    screenConsent: true,
    defaultLanguage: "javascript",
  });

  const baseMs = twentyMinsAgo.getTime();
  await repo.insertTelemetryEvents([
    ...[1, 2, 3, 4].flatMap((idx) => [
      {
        id: `demo_f_blur_${idx}_${crypto.randomUUID()}`,
        sessionId: s2.id,
        eventType: "integrity_blur" as const,
        clientTimestamp: new Date(baseMs + idx * 60_000),
        serverTimestamp: new Date(baseMs + idx * 60_000 + 150),
        metadata: JSON.stringify({
          triggerSource: "window.blur",
          visibilityState: "hidden",
        }),
      },
      {
        id: `demo_f_focus_${idx}_${crypto.randomUUID()}`,
        sessionId: s2.id,
        eventType: "integrity_focus" as const,
        clientTimestamp: new Date(baseMs + idx * 60_000 + 15_000),
        serverTimestamp: new Date(baseMs + idx * 60_000 + 15_150),
        metadata: JSON.stringify({
          triggerSource: "window.focus",
          visibilityState: "visible",
        }),
      },
    ]),
    {
      id: `demo_large_paste_${crypto.randomUUID()}`,
      sessionId: s2.id,
      eventType: "clipboard_paste",
      clientTimestamp: new Date(baseMs + 300_000),
      serverTimestamp: new Date(baseMs + 300_200),
      metadata: JSON.stringify({
        characterCount: 342,
        target: "code_editor",
        privacyRedacted: true,
      }),
    },
  ]);

  await repo.atomicFinalizeSession({
    sessionId: s2.id,
    finalStatus: "EXPIRED",
    language: "javascript",
    submittedAt: fiveMinsAgo,
    submissionSource: "AUTO_EXPIRATION",
    submittedCode: `function evaluateRequests(requests, maxRequests, windowSeconds) {
  const userLogs = new Map();
  return requests.map(([user, ts]) => {
    if (!userLogs.has(user)) userLogs.set(user, []);
    const arr = userLogs.get(user).filter((t) => t >= ts - windowSeconds + 1);
    if (arr.length < maxRequests) {
      arr.push(ts);
      userLogs.set(user, arr);
      return true;
    }
    userLogs.set(user, arr);
    return false;
  });
}`,
  });

  console.log("[DEV SEED] Successfully seeded 2 clearly labeled [DEMO] sessions.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
