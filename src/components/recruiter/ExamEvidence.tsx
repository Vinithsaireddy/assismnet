"use client";
import { useCallback, useEffect, useState } from "react";

type Evidence = {
  id: string;
  created: string;
  kind: string;
  reason: string;
  confidence: number;
  points: number;
  valid: boolean;
  snapshot: string | null;
  digest: string;
  decision: string | null;
  notes: string | null;
  updated: string | null;
};

export function ExamEvidence({
  sessionId,
  active,
}: {
  sessionId: string;
  active: boolean;
}) {
  const [data, setData] = useState<{ events: Evidence[]; riskScore: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(
    async (change?: object) => {
      setBusy(true);
      try {
        const res = await fetch(
          `/api/attempts/${sessionId}/evidence`,
          change
            ? {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(change),
              }
            : { cache: "no-store" },
        );
        const result = await res.json();
        if (!res.ok)
          throw Error(result.error?.message || "Evidence unavailable");
        setData(result);
        setError("");
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
    },
    [sessionId],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return (
    <section
      id="evidence"
      className="rounded-xl border border-slate-700 p-5 space-y-3 text-sm"
    >
      <div className="flex justify-between">
        <h2 className="font-semibold">
          Monitoring timeline · Risk {data?.riskScore ?? "…"} / 100
        </h2>
        <button
          className="text-indigo-300"
          disabled={busy}
          onClick={() => void refresh()}
        >
          Refresh events
        </button>
      </div>
      <p className="text-slate-400">
        Confidence refers to the browser signal. Review context before deciding.
        Decisions never change grades.
      </p>
      {error && <p role="alert">{error}</p>}
      {data?.events.length === 0 && <p>No retained events</p>}
      {data?.events.map((e) => (
        <article
          key={e.id}
          className="border-t border-slate-700 pt-4 flex flex-wrap gap-4"
        >
          {e.snapshot && (
            <img
              loading="lazy"
              alt="Webcam at event"
              width="240"
              className="self-start rounded"
              src={e.snapshot}
            />
          )}
          <div className="flex-1 min-w-0 space-y-2">
            <p>
              {new Date(e.created).toLocaleString()} · {e.kind} ·{" "}
              {e.confidence * 100}% · {e.decision === "Dismiss" ? 0 : e.points}{" "}
              points
            </p>
            <p>{e.reason}</p>
            <p className="text-xs text-slate-400 break-all">
              {e.valid
                ? "Verified SHA-256 " + e.digest
                : "Integrity failure. Do not rely on this record."}
            </p>
            <p className="text-indigo-300">
              {e.decision ?? "Awaiting review"}{" "}
              {e.updated && new Date(e.updated).toLocaleString()}
            </p>
            <form
              className="space-y-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                const decision = (
                  ev.nativeEvent as SubmitEvent
                ).submitter?.getAttribute("value");
                if (
                  !decision ||
                  (decision === "Delete" &&
                    !confirm(
                      "Permanently delete this event, image and review notes?",
                    ))
                )
                  return;
                void refresh({
                  id: e.id,
                  decision,
                  notes: new FormData(ev.currentTarget).get("notes"),
                });
              }}
            >
              <textarea
                aria-label="Review notes"
                name="notes"
                maxLength={2000}
                defaultValue={e.notes ?? ""}
                placeholder="Review notes"
                className="w-full rounded bg-slate-950 p-2"
              />
              <div className="flex gap-2 flex-wrap">
                {["Dismiss", "Confirm", "Needs follow-up", "Delete"].map(
                  (d) => (
                    <button
                      key={d}
                      value={d}
                      disabled={busy || (d === "Delete" ? active : !e.valid)}
                      className="bg-slate-800 rounded px-3 py-2 disabled:opacity-40"
                    >
                      {d}
                    </button>
                  ),
                )}
              </div>
            </form>
          </div>
        </article>
      ))}
    </section>
  );
}
