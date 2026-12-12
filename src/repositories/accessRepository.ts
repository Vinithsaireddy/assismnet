import crypto from "crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AuditLogRecord, UserRecord, UserRole } from "@/types/exam";

type Row = Record<string, unknown>;

function mapUser(r: Row): UserRecord {
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    role: r.role as UserRole,
    passwordHash: String(r.passwordHash),
    active: Boolean(r.active),
    createdAt: String(r.createdAt),
  };
}

/** Users, login sessions and the audit log. */
export class AccessRepository {
  constructor(private readonly db: DatabaseSync) {}

  countUsers(): number {
    return Number(
      (this.db.prepare(`SELECT COUNT(*) AS c FROM "User"`).get() as Row).c
    );
  }

  insertUser(u: UserRecord): void {
    this.db
      .prepare(
        `INSERT INTO "User" ("id","email","name","role","passwordHash","active","createdAt")
         VALUES (?,?,?,?,?,?,?)`
      )
      .run(u.id, u.email.toLowerCase(), u.name, u.role, u.passwordHash, u.active ? 1 : 0, u.createdAt);
  }

  findUserByEmail(email: string): UserRecord | null {
    const r = this.db
      .prepare(`SELECT * FROM "User" WHERE "email"=?`)
      .get(email.toLowerCase()) as Row | undefined;
    return r ? mapUser(r) : null;
  }

  findUserById(id: string): UserRecord | null {
    const r = this.db.prepare(`SELECT * FROM "User" WHERE "id"=?`).get(id) as
      | Row
      | undefined;
    return r ? mapUser(r) : null;
  }

  listUsers(): UserRecord[] {
    return (
      this.db.prepare(`SELECT * FROM "User" ORDER BY "createdAt" ASC`).all() as Row[]
    ).map(mapUser);
  }

  insertLoginSession(tokenHash: string, userId: string, expiresAt: string, now: string): void {
    this.db
      .prepare(
        `INSERT INTO "UserSession" ("id","tokenHash","userId","expiresAt","createdAt") VALUES (?,?,?,?,?)`
      )
      .run(crypto.randomUUID(), tokenHash, userId, expiresAt, now);
  }

  findLoginSession(tokenHash: string): { userId: string; expiresAt: string } | null {
    const r = this.db
      .prepare(`SELECT "userId","expiresAt" FROM "UserSession" WHERE "tokenHash"=?`)
      .get(tokenHash) as Row | undefined;
    return r ? { userId: String(r.userId), expiresAt: String(r.expiresAt) } : null;
  }

  deleteLoginSession(tokenHash: string): void {
    this.db.prepare(`DELETE FROM "UserSession" WHERE "tokenHash"=?`).run(tokenHash);
  }

  insertAudit(entry: Omit<AuditLogRecord, "id">): void {
    this.db
      .prepare(
        `INSERT INTO "AuditLog" ("id","actorId","actorRole","action","targetType","targetId","details","createdAt")
         VALUES (?,?,?,?,?,?,?,?)`
      )
      .run(
        crypto.randomUUID(),
        entry.actorId,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        JSON.stringify(entry.details ?? {}),
        entry.createdAt
      );
  }

  listAudit(limit = 200, targetId?: string): AuditLogRecord[] {
    const rows = (
      targetId
        ? this.db
            .prepare(`SELECT * FROM "AuditLog" WHERE "targetId"=? ORDER BY "createdAt" DESC LIMIT ?`)
            .all(targetId, limit)
        : this.db
            .prepare(`SELECT * FROM "AuditLog" ORDER BY "createdAt" DESC LIMIT ?`)
            .all(limit)
    ) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      actorId: (r.actorId as string | null) ?? null,
      actorRole: (r.actorRole as string | null) ?? null,
      action: String(r.action),
      targetType: String(r.targetType),
      targetId: (r.targetId as string | null) ?? null,
      details: (() => {
        try {
          return JSON.parse(String(r.details)) as Record<string, unknown>;
        } catch {
          return {};
        }
      })(),
      createdAt: String(r.createdAt),
    }));
  }
}
