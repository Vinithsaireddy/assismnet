import { SqliteSessionRepository } from "@/repositories/sqliteSessionRepository";
import { AssessmentService } from "./assessmentService";

let defaultServiceInstance: AssessmentService | null = null;

export function getAssessmentService(): AssessmentService {
  if (!defaultServiceInstance) {
    defaultServiceInstance = new AssessmentService(new SqliteSessionRepository());
  }
  return defaultServiceInstance;
}
