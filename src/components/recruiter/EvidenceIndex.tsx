"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Row = {
  sessionId: string;
  examId: string;
  name: string;
  email: string;
  startedAt: string;
  title: string;
  events: number;
  status: string;
};

export function EvidenceIndex() {
  const [rows, setRows] = useState<Row[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    async function load() {
      try {
        const response = await fetch("/api/attempts", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw Error();
        setRows((await response.json()).attempts);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError("Cannot load attempts. Check your sign-in. Retrying…");
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(load, 10000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  const matches = rows?.filter((r) =>
    [r.title, r.name, r.email, r.sessionId]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-lg font-semibold">Proctoring evidence</h2>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter evidence"
          placeholder="Candidate, exam or attempt ID"
          className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm w-72 max-w-full"
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {!matches && !error && <p>Loading attempts…</p>}
      {matches?.length === 0 && <p>No matching attempts.</p>}
      <div className="divide-y divide-slate-800 max-h-[60vh] overflow-auto">
        {matches?.map((row) => (
          <div
            key={row.sessionId}
            className="py-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <div className="min-w-0 break-words">
              <strong>
                {row.name} · {row.title}
              </strong>
              <p className="text-xs text-slate-400">
                {row.email} · {new Date(row.startedAt).toLocaleString()} ·{" "}
                {row.status}
              </p>
            </div>
            <Link
              prefetch={false}
              data-testid={"inspect-" + row.sessionId}
              href={"/recruiter/evidence/" + row.sessionId}
              className="rounded-lg px-3 py-2 bg-indigo-500/20 text-indigo-200"
            >
              Inspect evidence · {row.events} events
            </Link>
          </div>
        ))}
      </div>
      <Link
        href="/reviewer/sessions"
        className="inline-block text-xs text-slate-400 underline"
      >
        Older coding sessions and recordings
      </Link>
    </section>
  );
}
