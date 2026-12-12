import type { DatabaseSync } from "node:sqlite";

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db
    .prepare(`PRAGMA table_info("${table}")`)
    .all() as unknown as { name: string }[];
  return rows.some((r) => r.name === column);
}

function addColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  ddl: string
): void {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${ddl}`);
  }
}

interface Migration {
  id: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

/**
 * Ordered, additive migrations. Existing sessions are untouched: all new AssessmentSession
 * columns are nullable, so legacy (non-exam) sessions keep working unchanged.
 */
const MIGRATIONS: Migration[] = [
  {
    id: 2,
    name: "exam_platform_phase1",
    up(db) {
      addColumn(db, "AssessmentSession", "examId", "TEXT");
      addColumn(db, "AssessmentSession", "shuffleSeed", "TEXT");
      addColumn(db, "AssessmentSession", "gradingStatus", "TEXT");
      addColumn(db, "AssessmentSession", "totalScore", "REAL");
      addColumn(db, "AssessmentSession", "maxScore", "REAL");
      addColumn(db, "AssessmentSession", "passed", "INTEGER");
      addColumn(db, "AssessmentSession", "cameraCheck", "TEXT");

      db.exec(`
        CREATE INDEX IF NOT EXISTS "AssessmentSession_examId_idx"
          ON "AssessmentSession"("examId");

        CREATE TABLE IF NOT EXISTS "User" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "email" TEXT NOT NULL UNIQUE,
          "name" TEXT NOT NULL,
          "role" TEXT NOT NULL CHECK ("role" IN ('admin','recruiter')),
          "passwordHash" TEXT NOT NULL,
          "active" INTEGER NOT NULL DEFAULT 1,
          "createdAt" TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS "UserSession" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "tokenHash" TEXT NOT NULL UNIQUE,
          "userId" TEXT NOT NULL,
          "expiresAt" TEXT NOT NULL,
          "createdAt" TEXT NOT NULL,
          FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS "Exam" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "title" TEXT NOT NULL,
          "description" TEXT NOT NULL DEFAULT '',
          "instructions" TEXT NOT NULL DEFAULT '',
          "durationMinutes" INTEGER NOT NULL,
          "startsAt" TEXT,
          "endsAt" TEXT,
          "passingType" TEXT NOT NULL CHECK ("passingType" IN ('PERCENT','MARKS')),
          "passingValue" REAL NOT NULL,
          "negativeMarking" INTEGER NOT NULL DEFAULT 0,
          "negativeMarkFraction" REAL NOT NULL DEFAULT 0.25,
          "shuffleQuestions" INTEGER NOT NULL DEFAULT 0,
          "shuffleOptions" INTEGER NOT NULL DEFAULT 0,
          "proctoring" TEXT NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','PUBLISHED','ARCHIVED')),
          "version" INTEGER NOT NULL DEFAULT 1,
          "createdBy" TEXT NOT NULL,
          "createdAt" TEXT NOT NULL,
          "updatedAt" TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS "Exam_createdBy_idx" ON "Exam"("createdBy");
        CREATE INDEX IF NOT EXISTS "Exam_status_idx" ON "Exam"("status");

        CREATE TABLE IF NOT EXISTS "Question" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "examId" TEXT NOT NULL,
          "position" INTEGER NOT NULL,
          "type" TEXT NOT NULL CHECK ("type" IN ('MCQ_SINGLE','MCQ_MULTI','DESCRIPTIVE','CODING')),
          "prompt" TEXT NOT NULL,
          "marks" REAL NOT NULL CHECK ("marks" > 0),
          "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM',
          "tags" TEXT NOT NULL DEFAULT '[]',
          "explanation" TEXT,
          "config" TEXT NOT NULL,
          "createdAt" TEXT NOT NULL,
          "updatedAt" TEXT NOT NULL,
          FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS "Question_examId_position_idx" ON "Question"("examId","position");

        CREATE TABLE IF NOT EXISTS "Answer" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "sessionId" TEXT NOT NULL,
          "questionId" TEXT NOT NULL,
          "response" TEXT NOT NULL,
          "updatedAt" TEXT NOT NULL,
          "awardedMarks" REAL,
          "gradeState" TEXT,
          "gradedBy" TEXT,
          "gradingNote" TEXT,
          "gradedAt" TEXT,
          UNIQUE ("sessionId","questionId"),
          FOREIGN KEY ("sessionId") REFERENCES "AssessmentSession"("id") ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS "Answer_sessionId_idx" ON "Answer"("sessionId");

        CREATE TABLE IF NOT EXISTS "AuditLog" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "actorId" TEXT,
          "actorRole" TEXT,
          "action" TEXT NOT NULL,
          "targetType" TEXT NOT NULL,
          "targetId" TEXT,
          "details" TEXT NOT NULL DEFAULT '{}',
          "createdAt" TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
        CREATE INDEX IF NOT EXISTS "AuditLog_target_idx" ON "AuditLog"("targetType","targetId");
      `);
    },
  },
  {
    id: 3,
    name: "exam_monitoring",
    up(db) {
      db.exec(`
        CREATE TABLE ExamEvent (
          id TEXT PRIMARY KEY, sessionId TEXT NOT NULL REFERENCES AssessmentSession(id),
          examId TEXT NOT NULL, candidateId TEXT NOT NULL, kind TEXT NOT NULL,
          created TEXT NOT NULL, purgeAt TEXT NOT NULL, confidence REAL NOT NULL,
          reason TEXT NOT NULL, points INTEGER NOT NULL, counted INTEGER NOT NULL,
          image BLOB, digest TEXT NOT NULL
        );
        CREATE INDEX eventSession ON ExamEvent(sessionId,created);
        CREATE INDEX eventExpiry ON ExamEvent(purgeAt);
        CREATE TRIGGER immutableEvent BEFORE UPDATE ON ExamEvent
          BEGIN SELECT RAISE(ABORT,'Immutable evidence'); END;
        CREATE TABLE ExamReview (
          eventId TEXT PRIMARY KEY REFERENCES ExamEvent(id) ON DELETE CASCADE,
          decision TEXT NOT NULL, notes TEXT NOT NULL, reviewer TEXT NOT NULL, updated TEXT NOT NULL
        );
      `);
    },
  },
  {id:4,name:"attempt_gaze_accommodation",up(db){
    addColumn(db,"AssessmentSession","gazeDisabled","INTEGER NOT NULL DEFAULT 0");
  }},
  {id:5,name:"vision_health",up(db){
    db.exec(`CREATE TABLE VisionHealth (
      sessionId TEXT PRIMARY KEY REFERENCES AssessmentSession(id) ON DELETE CASCADE,
      samples INTEGER NOT NULL, lastSample TEXT NOT NULL, faceState TEXT NOT NULL,
      phoneState TEXT NOT NULL, purgeAt TEXT NOT NULL
    );
    CREATE INDEX visionExpiry ON VisionHealth(purgeAt);`);
  }},
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS "SchemaMigration" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "appliedAt" TEXT NOT NULL
  );`);

  const applied = new Set(
    (
      db.prepare(`SELECT "id" FROM "SchemaMigration"`).all() as unknown as {
        id: number;
      }[]
    ).map((r) => Number(r.id))
  );

  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      m.up(db);
      db.prepare(
        `INSERT INTO "SchemaMigration" ("id","name","appliedAt") VALUES (?,?,?)`
      ).run(m.id, m.name, new Date().toISOString());
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
  }
}
