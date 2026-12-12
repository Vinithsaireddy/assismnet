import crypto from "crypto";
import { generateSessionToken, hashSessionToken } from "@/lib/auth/token";
import type { AccessRepository } from "@/repositories/accessRepository";
import type { Actor, AuditLogRecord, UserRecord, UserRole } from "@/types/exam";
import { ServiceError } from "@/services/assessmentService";

export const USER_COOKIE_NAME = "proctor_user_session";
const LOGIN_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export class AccessService {
  private failures = new Map<string, { count: number; firstAt: number }>();

  constructor(
    private readonly repo: AccessRepository,
    private readonly clock: () => Date = () => new Date()
  ) {}

  /** Creates the first admin from ADMIN_EMAIL/ADMIN_PASSWORD only when no users exist. */
  bootstrapAdminFromEnv(): void {
    const email = process.env.ADMIN_EMAIL?.trim();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password || this.repo.countUsers() > 0) return;
    if (password.length < 10) {
      console.error("[ACCESS] ADMIN_PASSWORD must be at least 10 characters; admin not created");
      return;
    }
    this.repo.insertUser({
      id: crypto.randomUUID(),
      email: email.toLowerCase(),
      name: "Administrator",
      role: "admin",
      passwordHash: hashPassword(password),
      active: true,
      createdAt: this.clock().toISOString(),
    });
  }

  createUser(
    actor: Actor,
    input: { email: string; name: string; password: string; role: UserRole }
  ): Omit<UserRecord, "passwordHash"> {
    if (actor.role !== "admin")
      throw new ServiceError(403, "FORBIDDEN", "Only admins can create users");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email))
      throw new ServiceError(400, "INVALID_EMAIL", "Invalid email address");
    if (input.password.length < 10)
      throw new ServiceError(400, "WEAK_PASSWORD", "Password must be at least 10 characters");
    if (!["admin", "recruiter"].includes(input.role))
      throw new ServiceError(400, "INVALID_ROLE", "Role must be admin or recruiter");
    if (this.repo.findUserByEmail(input.email))
      throw new ServiceError(409, "USER_EXISTS", "A user with this email already exists");
    const user: UserRecord = {
      id: crypto.randomUUID(),
      email: input.email.toLowerCase(),
      name: input.name.trim().slice(0, 120) || input.email,
      role: input.role,
      passwordHash: hashPassword(input.password),
      active: true,
      createdAt: this.clock().toISOString(),
    };
    this.repo.insertUser(user);
    this.audit(actor, "USER_CREATED", "User", user.id, { email: user.email, role: user.role });
    const { passwordHash: _ph, ...safe } = user;
    void _ph;
    return safe;
  }

  listUsers(actor: Actor) {
    if (actor.role !== "admin")
      throw new ServiceError(403, "FORBIDDEN", "Only admins can list users");
    return this.repo.listUsers().map(({ passwordHash: _ph, ...u }) => {
      void _ph;
      return u;
    });
  }

  login(email: string, password: string): { token: string; user: Actor & { name: string } } {
    const key = email.trim().toLowerCase();
    const now = this.clock().getTime();
    const f = this.failures.get(key);
    if (f && f.count >= MAX_FAILED_LOGINS && now - f.firstAt < LOCKOUT_MS) {
      throw new ServiceError(429, "TOO_MANY_ATTEMPTS", "Too many failed logins. Try again later.");
    }

    const user = this.repo.findUserByEmail(key);
    // Always run a hash comparison so response time does not reveal whether the account exists.
    const ok = user
      ? verifyPassword(password, user.passwordHash)
      : (verifyPassword(password, hashPassword("dummy-password-for-timing")), false);

    if (!user || !user.active || !ok) {
      const cur = !f || now - f.firstAt >= LOCKOUT_MS ? { count: 0, firstAt: now } : f;
      this.failures.set(key, { count: cur.count + 1, firstAt: cur.firstAt });
      throw new ServiceError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    this.failures.delete(key);
    const token = generateSessionToken();
    this.repo.insertLoginSession(
      hashSessionToken(token),
      user.id,
      new Date(now + LOGIN_TTL_MS).toISOString(),
      new Date(now).toISOString()
    );
    this.audit({ id: user.id, role: user.role }, "LOGIN", "User", user.id, {});
    return { token, user: { id: user.id, role: user.role, email: user.email, name: user.name } };
  }

  logout(token: string): void {
    if (token) this.repo.deleteLoginSession(hashSessionToken(token));
  }

  authenticate(token: string | undefined): (Actor & { name: string }) | null {
    if (!token) return null;
    const session = this.repo.findLoginSession(hashSessionToken(token));
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= this.clock().getTime()) {
      this.repo.deleteLoginSession(hashSessionToken(token));
      return null;
    }
    const user = this.repo.findUserById(session.userId);
    if (!user || !user.active) return null;
    return { id: user.id, role: user.role, email: user.email, name: user.name };
  }

  audit(
    actor: Pick<Actor, "id" | "role"> | null,
    action: string,
    targetType: string,
    targetId: string | null,
    details: Record<string, unknown> = {}
  ): void {
    this.repo.insertAudit({
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? null,
      action,
      targetType,
      targetId,
      details,
      createdAt: this.clock().toISOString(),
    });
  }

  listAudit(actor: Actor, targetId?: string): AuditLogRecord[] {
    if (actor.role !== "admin" && !targetId)
      throw new ServiceError(403, "FORBIDDEN", "Only admins can view the full audit log");
    return this.repo.listAudit(200, targetId);
  }
}
