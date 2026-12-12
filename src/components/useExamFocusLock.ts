"use client";

import { useCallback, useEffect, useState } from "react";

/** Keep the workspace inaccessible independently of telemetry, network and grading. */
export function useExamFocusLock(sessionId: string, enabled: boolean) {
  const key = "exam-focus-lock:" + sessionId;
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    function lock() {
      setPaused(true);
      try {
        sessionStorage.setItem(key, "1");
      } catch {
        // The in-memory lock still works when browser storage is disabled.
      }
    }
    function checkVisibility() {
      if (document.hidden) lock();
    }
    let pending = false;
    try {
      pending = sessionStorage.getItem(key) === "1";
    } catch {
      // Browser storage is optional.
    }
    if (pending || document.hidden || !document.hasFocus()) lock();
    window.addEventListener("blur", lock);
    document.addEventListener("visibilitychange", checkVisibility);
    return () => {
      window.removeEventListener("blur", lock);
      document.removeEventListener("visibilitychange", checkVisibility);
    };
  }, [enabled, key]);

  const resume = useCallback(() => {
    if (document.hidden || !document.hasFocus()) return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // No persistent lock when storage is unavailable.
    }
    setPaused(false);
  }, [key]);

  return { paused: enabled && paused, resume };
}
