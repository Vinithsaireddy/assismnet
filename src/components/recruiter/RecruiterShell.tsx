"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ShieldCheck,
  ClipboardList,
  Users,
  Eye,
  LogOut,
  Loader2,
} from "lucide-react";
import type { UserRole } from "@/types/exam";

export interface CurrentRecruiterUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

interface RecruiterShellProps {
  children: (user: CurrentRecruiterUser) => React.ReactNode;
}

export function RecruiterShell({ children }: RecruiterShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentRecruiterUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          if (!cancelled) router.replace("/recruiter/login");
          return;
        }
        const data = await res.json();
        if (!cancelled) {
          setUser(data.user as CurrentRecruiterUser);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) router.replace("/recruiter/login");
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/recruiter/login");
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
        <span className="text-sm">Verifying recruiter session...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-950 text-slate-100">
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
                Recruiter Console
              </div>
            </div>
          </div>

          <nav className="p-4 space-y-1.5">
            <Link
              href="/recruiter/exams"
              data-testid="nav-recruiter-exams"
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                pathname?.startsWith("/recruiter/exams") ||
                pathname?.startsWith("/recruiter/attempts")
                  ? "bg-indigo-600/15 text-indigo-300 border border-indigo-500/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              Exams & Attempts
            </Link>

            <Link
              href="/recruiter/evidence"
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
            >
              <Eye className="w-4 h-4" />
              Proctoring Evidence
            </Link>

            {user.role === "admin" && (
              <Link
                href="/recruiter/admin"
                data-testid="nav-recruiter-admin"
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  pathname?.startsWith("/recruiter/admin")
                    ? "bg-indigo-600/15 text-indigo-300 border border-indigo-500/30"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <Users className="w-4 h-4" />
                Users & Audit Log
              </Link>
            )}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="px-2">
            <div className="text-xs font-medium text-white truncate">
              {user.name}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.email} •{" "}
              <span className="uppercase text-indigo-300">{user.role}</span>
            </div>
          </div>
          <button
            type="button"
            data-testid="recruiter-logout-btn"
            onClick={() => void handleLogout()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">{children(user)}</main>
    </div>
  );
}
