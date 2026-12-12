"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Lock, ShieldCheck, AlertCircle, Loader2, Home } from "lucide-react";

interface ReviewerLoginGateProps {
  onAuthenticated: () => void;
}

export function ReviewerLoginGate({ onAuthenticated }: ReviewerLoginGateProps) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passcode.trim()) {
      setError("Please enter the reviewer access passcode.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/reviewer/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Invalid reviewer passcode.");
        setIsLoading(false);
        return;
      }

      onAuthenticated();
    } catch {
      setError("Network error verifying reviewer access.");
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center">
            <Lock className="w-6 h-6 text-indigo-400" />
          </div>
          <h1 className="text-xl font-bold text-white">
            Internal Reviewer Authentication
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Candidate audit records and proctoring telemetry are restricted.
            Enter the configured <code className="text-indigo-300">REVIEWER_PASSCODE</code>{" "}
            (demo default: <code className="text-slate-200">proctor-admin-2026</code>).
          </p>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="reviewer-login-error"
            className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="reviewer-passcode"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Reviewer Passcode
            </label>
            <input
              id="reviewer-passcode"
              data-testid="reviewer-passcode-input"
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter reviewer passcode"
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <button
            type="submit"
            data-testid="reviewer-login-submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Verifying...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                Unlock Audit Dashboard
              </>
            )}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Demo Protected Access</span>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
          >
            <Home className="w-3.5 h-3.5" />
            Candidate Home
          </Link>
        </div>
      </div>
    </div>
  );
}
