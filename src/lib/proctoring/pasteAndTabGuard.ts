/**
 * Pure helper evaluating whether an incoming paste string matches text previously copied
 * or cut from inside the candidate's own code editor.
 *
 * Rules:
 * - If internalCopiedBuffer is non-null AND incomingPastedText exactly matches internalCopiedBuffer
 *   (or normalized CRLF/LF equivalent), it is an INTERNAL editor copy-paste -> ALLOWED.
 * - Otherwise, it came from an EXTERNAL source -> BLOCKED with warning.
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export interface PasteGuardDecision {
  allowed: boolean;
  source: "INTERNAL_EDITOR" | "EXTERNAL_BLOCKED";
  characterCount: number;
}

export function evaluateEditorPaste(
  incomingPastedText: string,
  internalCopiedBuffer: string | null
): PasteGuardDecision {
  const safeIncoming =
    typeof incomingPastedText === "string" ? incomingPastedText : "";
  const charCount = safeIncoming.length;

  // Empty paste (0 chars): harmless, allow without false warning
  if (charCount === 0) {
    return {
      allowed: true,
      source: "INTERNAL_EDITOR",
      characterCount: 0,
    };
  }

  if (
    internalCopiedBuffer !== null &&
    internalCopiedBuffer.length > 0 &&
    normalizeLineEndings(safeIncoming) ===
      normalizeLineEndings(internalCopiedBuffer)
  ) {
    return {
      allowed: true,
      source: "INTERNAL_EDITOR",
      characterCount: charCount,
    };
  }

  return {
    allowed: false,
    source: "EXTERNAL_BLOCKED",
    characterCount: charCount,
  };
}

export const MAX_TAB_SWITCH_WARNINGS = 3;

export interface TabStrikeDecision {
  strikeCount: number;
  remainingChances: number;
  shouldAutoSubmit: boolean;
  warningMessage: string;
}

/**
 * Evaluates tab-switch / window-blur strike count:
 * - Strikes 1, 2, 3: Issue explicit warning with remaining chances (2, 1, 0 remaining).
 * - Strike 4 (> 3): Trigger immediate automatic submission (AUTO_VIOLATION).
 */
export function evaluateTabSwitchStrike(
  currentStrikeCount: number,
  maxWarnings: number = MAX_TAB_SWITCH_WARNINGS
): TabStrikeDecision {
  const nextStrike = Math.max(1, currentStrikeCount);

  if (nextStrike > maxWarnings) {
    return {
      strikeCount: nextStrike,
      remainingChances: 0,
      shouldAutoSubmit: true,
      warningMessage: `Maximum tab-switch limit exceeded (${nextStrike}/${maxWarnings} warnings). Automatically submitting your assessment now.`,
    };
  }

  const remaining = maxWarnings - nextStrike;
  return {
    strikeCount: nextStrike,
    remainingChances: remaining,
    shouldAutoSubmit: false,
    warningMessage:
      remaining > 0
        ? `Warning (${nextStrike}/${maxWarnings}): Leaving or switching tabs is prohibited! You have ${remaining} ${
            remaining === 1 ? "chance" : "chances"
          } remaining before automatic submission.`
        : `Final Warning (${nextStrike}/${maxWarnings}): You have 0 chances remaining! Leaving this tab one more time will immediately auto-submit your exam.`,
  };
}
