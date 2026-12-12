"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function JoinExam() {
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <form
      id="join"
      className="mb-6 rounded-xl border border-indigo-500/40 bg-slate-900 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        const input = String(
          new FormData(e.currentTarget).get("invite"),
        ).trim();
        const id = input.match(
          /^(?:(?:https?:\/\/[^/]+)?\/exam\/)?([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/?(?:[?#].*)?$/i,
        )?.[1];
        if (!id)
          return setError(
            "Enter the exam code or the complete candidate link from your recruiter.",
          );
        // Only navigate within this deployment, never to a pasted arbitrary URL.
        router.push("/exam/" + id.toLowerCase());
      }}
    >
      <label className="font-semibold" htmlFor="invite">
        Join your recruiter’s exam
      </label>
      <p className="text-sm text-slate-400 mt-1">
        Paste your invitation link or exam code. You’ll review instructions and
        check your camera before starting.
      </p>
      <div className="mt-3 flex gap-2 flex-wrap">
        <input
          required
          id="invite"
          name="invite"
          autoComplete="off"
          placeholder="Exam link or code"
          className="min-w-0 flex-1 bg-slate-950 p-3 rounded-lg border border-slate-700"
        />
        <button className="bg-indigo-600 px-5 py-3 rounded-lg font-medium">
          Join exam
        </button>
      </div>
      {error && (
        <p role="alert" className="text-rose-300 text-sm mt-2">
          {error}
        </p>
      )}
    </form>
  );
}
