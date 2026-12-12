import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createRequire } from "module";
import type { DatabaseSync as NodeDatabaseSync } from "node:sqlite";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as {
  DatabaseSync: typeof NodeDatabaseSync;
};
import type {
  AssessmentSessionEntity,
  CandidateEntity,
  ConsentRecordEntity,
  EvidenceMediaType,
  EvidenceRecordEntity,
  IntegrityEventEntity,
  IntegrityEventType,
  SessionStatus,
  SubmissionSource,
  SupportedLanguage,
  ViolationType,
} from "@/types/assessment";
import type {
  CreateEvidenceRecordInput,
  CreateIntegrityEventRecord,
  CreateSessionRecordInput,
  FinalizeSubmissionParams,
  ISessionRepository,
  ListSessionsFilter,
} from "./interfaces";
import { runMigrations } from "./migrations";

function resolveSqliteFilePath(customPath?: string): string {
  if (customPath) return customPath;
  const envUrl = process.env.DATABASE_URL || "file:./dev.db";
  if (envUrl === ":memory:") return ":memory:";
  const stripped = envUrl.startsWith("file:")
    ? envUrl.slice("file:".length)
    : envUrl;
  if (path.isAbsolute(stripped)) {
    return stripped;
  }
  // Prisma convention resolves relative file:./dev.db inside prisma/ directory
  return path.resolve(process.cwd(), "prisma", stripped);
}

const globalForSqlite = globalThis as unknown as {
  sqliteDbInstance?: NodeDatabaseSync;
  sqliteDbPath?: string;
};

export function getSqliteDatabase(customPath?: string): NodeDatabaseSync {
  const targetPath = resolveSqliteFilePath(customPath);

  if (
    !customPath &&
    globalForSqlite.sqliteDbInstance &&
    globalForSqlite.sqliteDbPath === targetPath
  ) {
    return globalForSqlite.sqliteDbInstance;
  }

  if (targetPath !== ":memory:") {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  initializeSchema(db);
  runMigrations(db);

  if (!customPath) {
    globalForSqlite.sqliteDbInstance = db;
    globalForSqlite.sqliteDbPath = targetPath;
  }

  return db;
}

export function initializeSchema(db: NodeDatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS "Candidate" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "email" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS "Candidate_email_idx" ON "Candidate"("email");
    CREATE INDEX IF NOT EXISTS "Candidate_name_idx" ON "Candidate"("name");

    CREATE TABLE IF NOT EXISTS "AssessmentSession" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "candidateId" TEXT NOT NULL,
      "sessionTokenHash" TEXT NOT NULL UNIQUE,
      "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
      "startedAt" TEXT NOT NULL,
      "expiresAt" TEXT NOT NULL,
      "submittedAt" TEXT,
      "language" TEXT NOT NULL DEFAULT 'python',
      "submittedCode" TEXT,
      "score" INTEGER,
      "submissionSource" TEXT,
      "createdAt" TEXT NOT NULL,
      "updatedAt" TEXT NOT NULL,
      CONSTRAINT "AssessmentSession_candidateId_fkey"
        FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS "AssessmentSession_candidateId_idx" ON "AssessmentSession"("candidateId");
    CREATE INDEX IF NOT EXISTS "AssessmentSession_status_idx" ON "AssessmentSession"("status");
    CREATE INDEX IF NOT EXISTS "AssessmentSession_startedAt_idx" ON "AssessmentSession"("startedAt");
    CREATE INDEX IF NOT EXISTS "AssessmentSession_expiresAt_idx" ON "AssessmentSession"("expiresAt");

    CREATE TABLE IF NOT EXISTS "ConsentRecord" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "sessionId" TEXT NOT NULL UNIQUE,
      "webcamConsent" INTEGER NOT NULL,
      "screenConsent" INTEGER NOT NULL,
      "consentTimestamp" TEXT NOT NULL,
      CONSTRAINT "ConsentRecord_sessionId_fkey"
        FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS "IntegrityEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "sessionId" TEXT NOT NULL,
      "eventType" TEXT NOT NULL,
      "clientTimestamp" TEXT NOT NULL,
      "serverTimestamp" TEXT NOT NULL,
      "metadata" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL,
      CONSTRAINT "IntegrityEvent_sessionId_fkey"
        FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS "IntegrityEvent_sessionId_clientTimestamp_idx"
      ON "IntegrityEvent"("sessionId", "clientTimestamp");
    CREATE INDEX IF NOT EXISTS "IntegrityEvent_sessionId_eventType_idx"
      ON "IntegrityEvent"("sessionId", "eventType");

    CREATE TABLE IF NOT EXISTS "EvidenceRecord" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "sessionId" TEXT NOT NULL,
      "violationType" TEXT NOT NULL,
      "mediaType" TEXT NOT NULL,
      "mimeType" TEXT NOT NULL,
      "storageKey" TEXT NOT NULL,
      "byteSize" INTEGER NOT NULL,
      "durationMs" INTEGER,
      "clientTimestamp" TEXT NOT NULL,
      "serverTimestamp" TEXT NOT NULL,
      "metadata" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL,
      CONSTRAINT "EvidenceRecord_sessionId_fkey"
        FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS "EvidenceRecord_sessionId_clientTimestamp_idx"
      ON "EvidenceRecord"("sessionId", "clientTimestamp");
    CREATE INDEX IF NOT EXISTS "EvidenceRecord_sessionId_violationType_idx"
      ON "EvidenceRecord"("sessionId", "violationType");
  `);
}

interface RawSessionRow {
  id: string;
  candidateId: string;
  sessionTokenHash: string;
  status: string;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  language: string;
  submittedCode: string | null;
  score: number | null;
  submissionSource: string | null;
  createdAt: string;
  updatedAt: string;
  cand_id?: string;
  cand_name?: string;
  cand_email?: string;
  cand_createdAt?: string;
  cons_id?: string | null;
  cons_webcam?: number | null;
  cons_screen?: number | null;
  cons_timestamp?: string | null;
}

interface RawEventRow {
  id: string;
  sessionId: string;
  eventType: string;
  clientTimestamp: string;
  serverTimestamp: string;
  metadata: string;
  createdAt: string;
}

interface RawEvidenceRow {
  id: string;
  sessionId: string;
  violationType: string;
  mediaType: string;
  mimeType: string;
  storageKey: string;
  byteSize: number;
  durationMs: number | null;
  clientTimestamp: string;
  serverTimestamp: string;
  metadata: string;
  createdAt: string;
}

function mapRawEvidence(e: RawEvidenceRow): EvidenceRecordEntity {
  return {
    id: e.id,
    sessionId: e.sessionId,
    violationType: e.violationType as ViolationType,
    mediaType: e.mediaType as EvidenceMediaType,
    mimeType: e.mimeType,
    storageKey: e.storageKey,
    byteSize: Number(e.byteSize),
    durationMs: e.durationMs !== null && e.durationMs !== undefined ? Number(e.durationMs) : null,
    clientTimestamp: new Date(e.clientTimestamp),
    serverTimestamp: new Date(e.serverTimestamp),
    metadata: e.metadata,
    createdAt: new Date(e.createdAt),
  };
}

function mapRowToSession(
  row: RawSessionRow,
  events?: RawEventRow[],
  evidenceRows?: RawEvidenceRow[]
): AssessmentSessionEntity {
  const candidate: CandidateEntity | undefined = row.cand_id
    ? {
        id: row.cand_id,
        name: row.cand_name ?? "",
        email: row.cand_email ?? "",
        createdAt: new Date(row.cand_createdAt ?? row.createdAt),
      }
    : undefined;

  const consentRecord: ConsentRecordEntity | null | undefined =
    row.cons_id !== undefined
      ? row.cons_id
        ? {
            id: row.cons_id,
            sessionId: row.id,
            webcamConsent: Boolean(row.cons_webcam),
            screenConsent: Boolean(row.cons_screen),
            consentTimestamp: new Date(row.cons_timestamp ?? row.createdAt),
          }
        : null
      : undefined;

  const integrityEvents: IntegrityEventEntity[] | undefined = events?.map(
    (e) => ({
      id: e.id,
      sessionId: e.sessionId,
      eventType: e.eventType as IntegrityEventType,
      clientTimestamp: new Date(e.clientTimestamp),
      serverTimestamp: new Date(e.serverTimestamp),
      metadata: e.metadata,
      createdAt: new Date(e.createdAt),
    })
  );

  return {
    id: row.id,
    candidateId: row.candidateId,
    sessionTokenHash: row.sessionTokenHash,
    status: row.status as SessionStatus,
    startedAt: new Date(row.startedAt),
    expiresAt: new Date(row.expiresAt),
    submittedAt: row.submittedAt ? new Date(row.submittedAt) : null,
    language: row.language as SupportedLanguage,
    submittedCode: row.submittedCode,
    score: row.score ?? null,
    submissionSource: (row.submissionSource as SubmissionSource) ?? null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    candidate,
    consentRecord,
    integrityEvents,
    evidenceRecords: evidenceRows?.map(mapRawEvidence),
  };
}

/**
 * Production-grade SQLite Repository backed by Node's native SQLite engine,
 * maintaining 100% table & column parity with prisma/schema.prisma without external binary download failures.
 */
export class SqliteSessionRepository implements ISessionRepository {
  readonly db: NodeDatabaseSync;

  constructor(customDbPath?: string, private readonly legacyOnly = false) {
    this.db = getSqliteDatabase(customDbPath);
  }

  async createSessionWithConsent(
    input: CreateSessionRecordInput
  ): Promise<AssessmentSessionEntity> {
    const candidateId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const consentId = crypto.randomUUID();
    const startedIso = input.startedAt.toISOString();
    const expiresIso = input.expiresAt.toISOString();
    const lang = input.defaultLanguage ?? "python";
    const initialCode = input.initialCode ?? null;

    this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      this.db
        .prepare(
          `INSERT INTO "Candidate" ("id", "name", "email", "createdAt")
           VALUES (?, ?, ?, ?)`
        )
        .run(candidateId, input.candidateName, input.candidateEmail, startedIso);

      this.db
        .prepare(
          `INSERT INTO "AssessmentSession" (
             "id", "candidateId", "sessionTokenHash", "status",
             "startedAt", "expiresAt", "submittedAt", "language",
             "submittedCode", "score", "submissionSource", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, 'IN_PROGRESS', ?, ?, NULL, ?, ?, NULL, NULL, ?, ?)`
        )
        .run(
          sessionId,
          candidateId,
          input.sessionTokenHash,
          startedIso,
          expiresIso,
          lang,
          initialCode,
          startedIso,
          startedIso
        );

      this.db
        .prepare(
          `INSERT INTO "ConsentRecord" (
             "id", "sessionId", "webcamConsent", "screenConsent", "consentTimestamp"
           ) VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          consentId,
          sessionId,
          input.webcamConsent ? 1 : 0,
          input.screenConsent ? 1 : 0,
          startedIso
        );

      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }

    const created = await this.findSessionById(sessionId, true);
    if (!created) {
      throw new Error("Failed to load newly created assessment session");
    }
    return created;
  }

  async findSessionById(
    sessionId: string,
    includeDetails = false
  ): Promise<AssessmentSessionEntity | null> {
    if (!includeDetails) {
      const row = this.db
        .prepare(`SELECT * FROM "AssessmentSession" WHERE "id" = ? ${this.legacyOnly ? "AND examId IS NULL" : ""}`)
        .get(sessionId) as unknown as RawSessionRow | undefined;
      return row ? mapRowToSession(row) : null;
    }

    const row = this.db
      .prepare(
        `SELECT
           s.*,
           c."id" AS cand_id, c."name" AS cand_name, c."email" AS cand_email, c."createdAt" AS cand_createdAt,
           cr."id" AS cons_id, cr."webcamConsent" AS cons_webcam, cr."screenConsent" AS cons_screen, cr."consentTimestamp" AS cons_timestamp
         FROM "AssessmentSession" s
         JOIN "Candidate" c ON c."id" = s."candidateId"
         LEFT JOIN "ConsentRecord" cr ON cr."sessionId" = s."id"
         WHERE s."id" = ? ${this.legacyOnly ? "AND s.examId IS NULL" : ""}`
      )
      .get(sessionId) as unknown as RawSessionRow | undefined;

    if (!row) return null;

    const events = this.db
      .prepare(
        `SELECT * FROM "IntegrityEvent"
         WHERE "sessionId" = ?
         ORDER BY "clientTimestamp" ASC, "serverTimestamp" ASC`
      )
      .all(sessionId) as unknown as RawEventRow[];

    const evidenceRows = this.db
      .prepare(
        `SELECT * FROM "EvidenceRecord"
         WHERE "sessionId" = ?
         ORDER BY "clientTimestamp" ASC, "serverTimestamp" ASC`
      )
      .all(sessionId) as unknown as RawEvidenceRow[];

    return mapRowToSession(row, events, evidenceRows);
  }

  async atomicFinalizeSession(
    params: FinalizeSubmissionParams
  ): Promise<boolean> {
    const submittedIso = params.submittedAt.toISOString();
    const stmt = this.db.prepare(
      `UPDATE "AssessmentSession"
       SET "status" = ?,
           "submittedCode" = ?,
           "language" = ?,
           "submittedAt" = ?,
           "submissionSource" = ?,
           "updatedAt" = ?
       WHERE "id" = ? AND "status" = 'IN_PROGRESS'`
    );

    const res = stmt.run(
      params.finalStatus,
      params.submittedCode,
      params.language,
      submittedIso,
      params.submissionSource,
      submittedIso,
      params.sessionId
    );

    return Number(res.changes) === 1;
  }

  async expireOverdueSessions(cutoffTime: Date): Promise<number> {
    const cutoffIso = cutoffTime.toISOString();
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE "AssessmentSession"
         SET "status" = 'EXPIRED',
             "submissionSource" = COALESCE("submissionSource", 'SYSTEM_EXPIRATION'),
             "updatedAt" = ?
         WHERE "status" = 'IN_PROGRESS' AND "expiresAt" < ?`
      )
      .run(nowIso, cutoffIso);

    return Number(res.changes);
  }

  async insertTelemetryEvents(
    events: CreateIntegrityEventRecord[]
  ): Promise<{ inserted: number; duplicatesSkipped: number }> {
    if (events.length === 0) {
      return { inserted: 0, duplicatesSkipped: 0 };
    }

    let inserted = 0;
    let duplicatesSkipped = 0;

    const insertStmt = this.db.prepare(
      `INSERT OR IGNORE INTO "IntegrityEvent" (
         "id", "sessionId", "eventType", "clientTimestamp", "serverTimestamp", "metadata", "createdAt"
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      for (const ev of events) {
        const serverIso = ev.serverTimestamp.toISOString();
        const res = insertStmt.run(
          ev.id,
          ev.sessionId,
          ev.eventType,
          ev.clientTimestamp.toISOString(),
          serverIso,
          ev.metadata,
          serverIso
        );
        if (Number(res.changes) === 1) {
          inserted++;
        } else {
          duplicatesSkipped++;
        }
      }
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }

    return { inserted, duplicatesSkipped };
  }

  async insertEvidenceRecord(
    record: CreateEvidenceRecordInput
  ): Promise<{ inserted: boolean; record: EvidenceRecordEntity }> {
    const existing = await this.findEvidenceById(record.id);
    if (existing) {
      return { inserted: false, record: existing };
    }

    const serverIso = record.serverTimestamp.toISOString();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO "EvidenceRecord" (
           "id", "sessionId", "violationType", "mediaType", "mimeType",
           "storageKey", "byteSize", "durationMs",
           "clientTimestamp", "serverTimestamp", "metadata", "createdAt"
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.sessionId,
        record.violationType,
        record.mediaType,
        record.mimeType,
        record.storageKey,
        record.byteSize,
        record.durationMs ?? null,
        record.clientTimestamp.toISOString(),
        serverIso,
        record.metadata,
        serverIso
      );

    const fetched = await this.findEvidenceById(record.id);
    return {
      inserted: Number(res.changes) === 1,
      record:
        fetched ?? {
          ...record,
          createdAt: record.serverTimestamp,
        },
    };
  }

  async findEvidenceById(
    evidenceId: string
  ): Promise<EvidenceRecordEntity | null> {
    const row = this.db
      .prepare(`SELECT * FROM "EvidenceRecord" WHERE "id" = ? ${this.legacyOnly ? "AND sessionId IN (SELECT id FROM AssessmentSession WHERE examId IS NULL)" : ""}`)
      .get(evidenceId) as unknown as RawEvidenceRow | undefined;
    return row ? mapRawEvidence(row) : null;
  }

  async saveDraftCode(
    sessionId: string,
    code: string,
    language: SupportedLanguage
  ): Promise<void> {
    this.db
      .prepare(
        `UPDATE "AssessmentSession"
         SET "submittedCode" = ?, "language" = ?, "updatedAt" = ?
         WHERE "id" = ? AND "status" = 'IN_PROGRESS'`
      )
      .run(code, language, new Date().toISOString(), sessionId);
  }

  async listSessionsForReviewer(
    filter?: ListSessionsFilter
  ): Promise<AssessmentSessionEntity[]> {
    const clauses: string[] = this.legacyOnly ? ["s.examId IS NULL"] : [];
    const args: (string | number)[] = [];

    if (filter?.status) {
      clauses.push(`s."status" = ?`);
      args.push(filter.status);
    }

    if (filter?.search?.trim()) {
      const q = `%${filter.search.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(c."name") LIKE ? OR LOWER(c."email") LIKE ? OR LOWER(s."id") LIKE ?)`
      );
      args.push(q, q, q);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const orderDir = filter?.sortOrder === "asc" ? "ASC" : "DESC";

    const rows = this.db
      .prepare(
        `SELECT
           s.*,
           c."id" AS cand_id, c."name" AS cand_name, c."email" AS cand_email, c."createdAt" AS cand_createdAt,
           cr."id" AS cons_id, cr."webcamConsent" AS cons_webcam, cr."screenConsent" AS cons_screen, cr."consentTimestamp" AS cons_timestamp
         FROM "AssessmentSession" s
         JOIN "Candidate" c ON c."id" = s."candidateId"
         LEFT JOIN "ConsentRecord" cr ON cr."sessionId" = s."id"
         ${whereSql}
         ORDER BY s."startedAt" ${orderDir}`
      )
      .all(...args) as unknown as RawSessionRow[];

    if (rows.length === 0) return [];

    const allEventsStmt = this.db.prepare(
      `SELECT * FROM "IntegrityEvent"
       WHERE "sessionId" = ?
       ORDER BY "clientTimestamp" ASC, "serverTimestamp" ASC`
    );

    const allEvidenceStmt = this.db.prepare(
      `SELECT * FROM "EvidenceRecord"
       WHERE "sessionId" = ?
       ORDER BY "clientTimestamp" ASC, "serverTimestamp" ASC`
    );

    return rows.map((row) => {
      const evs = allEventsStmt.all(row.id) as unknown as RawEventRow[];
      const evidenceRows = allEvidenceStmt.all(
        row.id
      ) as unknown as RawEvidenceRow[];
      return mapRowToSession(row, evs, evidenceRows);
    });
  }
}
