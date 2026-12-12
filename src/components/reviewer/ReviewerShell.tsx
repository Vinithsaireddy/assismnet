"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, Users, LogOut, ExternalLink } from "lucide-react";

interface ReviewerShellProps {
  children: React.ReactNode;
  onLogout: () => void;
}

export function ReviewerShell({ children, onLogout }: ReviewerShellProps) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-950 text-slate-100">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-slate-900/70 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col justify-between shrink-0">
        <div>
          <div className="h-16 px-6 border-b border-slate-800 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="font-semibold text-sm text-white leading-tight">
                SentinelEval
              </div>
              <div className="text-[11px] text-indigo-400 font-medium">
                Reviewer Audit Console
              </div>
            </div>
          </div>

          <nav className="p-4 space-y-1.5">
            <Link
              href="/reviewer/sessions"
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                pathname?.startsWith("/reviewer/sessions")
                  ? "bg-indigo-600/15 text-indigo-300 border border-indigo-500/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <Users className="w-4 h-4" />
              Candidate Roster
            </Link>

            <Link
              href="/candidate/start"
              target="_blank"
              className="flex items-center justify-between px-3 py-2 rounded-lg text-sm text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
            >
              <span>Launch Candidate Flow</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            data-testid="reviewer-logout-btn"
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out Reviewer
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 overflow-y-auto">{children}</main>
    </div>
  );
}
