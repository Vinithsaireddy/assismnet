import Link from "next/link";
import {
  ShieldCheck,
  Code2,
  Clock,
  Eye,
  ArrowRight,
  Lock,
  CheckCircle2,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center shadow-sm shadow-indigo-500/20">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="font-semibold text-lg tracking-tight text-white">
              Sentinel<span className="text-indigo-400">Eval</span>
            </span>
          </div>

          <nav className="flex items-center gap-3">
            <Link
              href="/recruiter/exams"
              data-testid="landing-recruiter-btn"
              className="text-sm text-indigo-300 hover:text-white px-3 py-1.5 rounded-md border border-indigo-500/30 hover:border-indigo-400 transition-colors flex items-center gap-1.5"
            >
              Recruiter Console
            </Link>
            <Link
              href="/reviewer/sessions"
              className="text-sm text-slate-300 hover:text-white px-3 py-1.5 rounded-md border border-slate-800 hover:border-slate-700 transition-colors flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              Reviewer Portal
            </Link>
            <Link
              href="/candidate/start"
              className="text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-1.5 rounded-md transition-colors"
            >
              Start Assessment
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col justify-center max-w-6xl mx-auto px-6 py-16">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-medium mb-6">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Proctored Engineering Assessment Environment
          </div>

          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-tight mb-6">
            Technical Coding Evaluation with{" "}
            <span className="text-indigo-400">Transparent Integrity</span>
          </h1>

          <p className="text-lg text-slate-400 leading-relaxed mb-8 max-w-2xl">
            Complete a 15-minute algorithmic coding assessment in Python,
            JavaScript, or Java. Built with authoritative server timing,
            privacy-first telemetry, and resilient offline submission recovery.
          </p>

          <div className="flex flex-wrap items-center gap-4 mb-14">
            <Link
              href="/candidate/start"
              data-testid="landing-start-btn"
              className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-6 py-3 rounded-lg shadow-lg shadow-indigo-600/20 transition-all"
            >
              Enter Candidate Onboarding
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href="/reviewer/sessions"
              data-testid="landing-reviewer-btn"
              className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 font-medium px-6 py-3 rounded-lg transition-colors"
            >
              Open Reviewer Audit Dashboard
            </Link>
          </div>
        </div>

        {/* Feature Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="w-10 h-10 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-4">
              <Clock className="w-5 h-5 text-indigo-400" />
            </div>
            <h2 className="text-base font-semibold text-white mb-2">
              Authoritative 15-Minute Clock
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Deadlines are enforced strictly on the backend. Browser refreshes
              never reset the timer, and code auto-submits cleanly upon
              expiration.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mb-4">
              <Eye className="w-5 h-5 text-emerald-400" />
            </div>
            <h2 className="text-base font-semibold text-white mb-2">
              Privacy-Respecting Proctoring
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Explicit candidate consent before launch. Clipboard monitoring
              records only character counts—never actual clipboard contents.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-4">
              <Code2 className="w-5 h-5 text-amber-400" />
            </div>
            <h2 className="text-base font-semibold text-white mb-2">
              Multi-Language Workspace
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Syntax-aware editor supporting Python, JavaScript, and Java with
              automatic local draft caching and idempotent submission safety.
            </p>
          </div>
        </div>

        {/* Assessment Checklist Footer */}
        <div className="mt-12 pt-8 border-t border-slate-900 flex flex-wrap items-center gap-6 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            Duration: 15:00 Strict Limit
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            1 Technical Problem
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            Supported: Python 3, JavaScript (Node), Java
          </span>
        </div>
      </main>
    </div>
  );
}
