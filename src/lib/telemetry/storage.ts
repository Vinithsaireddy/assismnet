import type { SupportedLanguage } from "@/types/assessment";

export interface StoredSessionCredentials {
  sessionId: string;
  sessionToken: string;
  startedAt: string;
  expiresAt: string;
}

export interface PendingSubmissionRecovery {
  sessionId: string;
  submittedCode: string;
  language: SupportedLanguage;
  submissionSource: "MANUAL" | "AUTO_EXPIRATION" | "AUTO_VIOLATION";
  failedAt: string;
}

const TOKEN_KEY_PREFIX = "proctor_session_creds_";
const RECOVERY_KEY_PREFIX = "proctor_pending_submit_";
const DRAFT_KEY_PREFIX = "proctor_code_draft_";
const TAB_STRIKES_KEY_PREFIX = "proctor_tab_strikes_";

export function saveSessionCredentials(creds: StoredSessionCredentials): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${TOKEN_KEY_PREFIX}${creds.sessionId}`,
      JSON.stringify(creds)
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadSessionCredentials(
  sessionId: string
): StoredSessionCredentials | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${TOKEN_KEY_PREFIX}${sessionId}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSessionCredentials;
  } catch {
    return null;
  }
}

export function saveLocalDraft(
  sessionId: string,
  language: SupportedLanguage,
  code: string
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${DRAFT_KEY_PREFIX}${sessionId}_${language}`,
      code
    );
  } catch {
    // Ignore
  }
}

export function loadLocalDraft(
  sessionId: string,
  language: SupportedLanguage
): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(
      `${DRAFT_KEY_PREFIX}${sessionId}_${language}`
    );
  } catch {
    return null;
  }
}

export function savePendingSubmissionRecovery(
  recovery: PendingSubmissionRecovery
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${RECOVERY_KEY_PREFIX}${recovery.sessionId}`,
      JSON.stringify(recovery)
    );
  } catch {
    // Ignore
  }
}

export function loadPendingSubmissionRecovery(
  sessionId: string
): PendingSubmissionRecovery | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(
      `${RECOVERY_KEY_PREFIX}${sessionId}`
    );
    if (!raw) return null;
    return JSON.parse(raw) as PendingSubmissionRecovery;
  } catch {
    return null;
  }
}

export function clearPendingSubmissionRecovery(sessionId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${RECOVERY_KEY_PREFIX}${sessionId}`);
  } catch {
    // Ignore
  }
}

export function loadTabSwitchStrikes(sessionId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(
      `${TAB_STRIKES_KEY_PREFIX}${sessionId}`
    );
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
  } catch {
    return 0;
  }
}

export function saveTabSwitchStrikes(sessionId: string, count: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${TAB_STRIKES_KEY_PREFIX}${sessionId}`,
      String(Math.max(0, Math.floor(count)))
    );
  } catch {
    // Ignore
  }
}
