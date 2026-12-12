import { getSqliteDatabase } from "../src/repositories/sqliteSessionRepository";

const db = getSqliteDatabase();
const tables = db
  .prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`)
  .all();
console.log("[DB INIT] Verified SQLite schema tables:", tables);
