import { getSqliteDatabase } from "../src/repositories/sqliteSessionRepository";

const result = getSqliteDatabase()
  .prepare("DELETE FROM ExamEvent WHERE purgeAt <= ?")
  .run(new Date().toISOString());
console.log("Expired exam events removed", result.changes);

getSqliteDatabase().prepare("DELETE FROM VisionHealth WHERE purgeAt <= ?").run(new Date().toISOString());
