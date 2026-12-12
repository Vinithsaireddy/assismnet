"use client";

import React, { useCallback, useEffect, useState } from "react";
import { UserPlus, Shield, Loader2, AlertCircle } from "lucide-react";
import {EvidenceIndex} from "@/components/recruiter/EvidenceIndex";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import type { AuditLogRecord, UserRole } from "@/types/exam";

interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export default function RecruiterAdminPage() {
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [audit, setAudit] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("recruiter");
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, aRes] = await Promise.all([
        fetch("/api/users"),
        fetch("/api/audit"),
      ]);
      if (!uRes.ok || !aRes.ok) {
        const d = await (uRes.ok ? aRes : uRes).json();
        throw new Error(d?.error?.message || "Admin access required");
      }
      const uData = await uRes.json();
      const aData = await aRes.json();
      setUsers(uData.users || []);
      setAudit(aData.entries || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, password, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || "Cannot create user");
      setEmail("");
      setName("");
      setPassword("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error creating user");
    } finally {
      setCreating(false);
    }
  }

  return (
    <RecruiterShell>
      {() => (
        <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-white">
              Admin: Users & System Audit Log
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Provision recruiter accounts and review all administrative and
              grading actions.
            </p>
          </div>

          {!loading && !error && <EvidenceIndex/>}
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-4">
                <form
                  onSubmit={handleCreateUser}
                  className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3"
                >
                  <div className="text-sm font-semibold text-white flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-indigo-400" />
                    Add Recruiter / Admin User
                  </div>
                  <input
                    type="text"
                    placeholder="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Work Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="password"
                    required
                    minLength={10}
                    placeholder="Password (min 10 chars)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  >
                    <option value="recruiter">Recruiter</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                  >
                    {creating ? "Creating..." : "Create Account"}
                  </button>
                </form>

                <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2.5">
                  <div className="text-sm font-semibold text-white">
                    Accounts ({users.length})
                  </div>
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="text-white font-medium">{u.name}</div>
                        <div className="text-slate-400">{u.email}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 uppercase font-mono text-[10px]">
                        {u.role}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3 max-h-[640px] flex flex-col">
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-400" />
                  Global Audit Log ({audit.length})
                </div>
                <div className="overflow-y-auto space-y-2 text-xs flex-1">
                  {audit.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-indigo-300 font-semibold">
                          {entry.action}
                        </span>
                        <span className="text-slate-500 font-mono">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-slate-400">
                        {entry.targetType}{" "}
                        {entry.targetId ? `(${entry.targetId.slice(0, 8)}...)` : ""} •{" "}
                        {JSON.stringify(entry.details)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </RecruiterShell>
  );
}
