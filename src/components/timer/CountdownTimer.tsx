"use client";

import React, { useEffect, useState, useRef } from "react";
import { Clock, AlertTriangle } from "lucide-react";
import { formatCountdown } from "@/lib/timer/deadline";

interface CountdownTimerProps {
  expiresAtIso: string;
  serverNowIso: string;
  isLocked: boolean;
  onExpire: () => void;
}

export function CountdownTimer({
  expiresAtIso,
  serverNowIso,
  isLocked,
  onExpire,
}: CountdownTimerProps) {
  // Compute clock offset between serverNow and client Date.now() so client clock manipulation does not extend countdown
  const serverOffsetMsRef = useRef<number>(0);
  const expiredTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    const serverMs = Date.parse(serverNowIso);
    if (!Number.isNaN(serverMs)) {
      serverOffsetMsRef.current = serverMs - Date.now();
    }
  }, [serverNowIso]);

  const computeRemaining = (): number => {
    const expMs = Date.parse(expiresAtIso);
    if (Number.isNaN(expMs)) return 0;
    const authoritativeNowMs = Date.now() + serverOffsetMsRef.current;
    const diffMs = expMs - authoritativeNowMs;
    if (diffMs <= 0) return 0;
    return Math.ceil(diffMs / 1000);
  };

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemaining()
  );

  useEffect(() => {
    if (isLocked) return;

    const tick = () => {
      const next = computeRemaining();
      setRemainingSeconds(next);
      if (next <= 0 && !expiredTriggeredRef.current) {
        expiredTriggeredRef.current = true;
        onExpire();
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAtIso, isLocked]);

  const isUrgent = remainingSeconds <= 120 && remainingSeconds > 0 && !isLocked;
  const isZero = remainingSeconds <= 0 || isLocked;

  return (
    <div
      data-testid="countdown-timer"
      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border font-mono text-sm font-semibold transition-colors ${
        isZero
          ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
          : isUrgent
          ? "bg-amber-500/15 border-amber-500/40 text-amber-300 animate-pulse"
          : "bg-slate-900 border-slate-700 text-slate-100"
      }`}
    >
      {isUrgent ? (
        <AlertTriangle className="w-4 h-4 text-amber-400" />
      ) : (
        <Clock className="w-4 h-4 text-indigo-400" />
      )}
      <span>{isLocked && remainingSeconds <= 0 ? "00:00" : formatCountdown(remainingSeconds)}</span>
    </div>
  );
}
