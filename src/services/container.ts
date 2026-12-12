import {
  getSqliteDatabase,
  SqliteSessionRepository,
} from "@/repositories/sqliteSessionRepository";
import { AccessRepository } from "@/repositories/accessRepository";
import { ExamRepository } from "@/repositories/examRepository";
import { AccessService } from "./accessService";
import { AssessmentService } from "./assessmentService";
import { ExamService } from "./examService";

interface Container {
  assessment?: AssessmentService;
  access?: AccessService;
  exams?: ExamService;
  sessionRepo?: SqliteSessionRepository;
}

// Pinned on globalThis so route bundles / dev hot-reloads share one set of services
// (and one login rate-limit table).
const g = globalThis as unknown as { __proctorContainer?: Container };
const c: Container = (g.__proctorContainer ??= {});

function sessionRepo(): SqliteSessionRepository {
  return (c.sessionRepo ??= new SqliteSessionRepository());
}

export function getAssessmentService(): AssessmentService {
  return (c.assessment ??= new AssessmentService(new SqliteSessionRepository(undefined, true)));
}

export function getAccessService(): AccessService {
  if (!c.access) {
    c.access = new AccessService(new AccessRepository(getSqliteDatabase()));
    c.access.bootstrapAdminFromEnv();
  }
  return c.access;
}

export function getExamService(): ExamService {
  return (c.exams ??= new ExamService(
    new ExamRepository(getSqliteDatabase()),
    sessionRepo(),
    getAccessService()
  ));
}
