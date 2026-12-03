"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * A seconds countdown for "resend in 42s". `start(seconds)` is meant for event handlers and effects; the clock is read
 * there, never during render.
 */
export function useCooldown() {
  const [state, setState] = useState({ until: 0, now: 0 });

  useEffect(() => {
    if (!state.until) return;
    const timer = setInterval(() => setState((s) => ({ ...s, now: Date.now() })), 500);
    return () => clearInterval(timer);
  }, [state.until]);

  const start = useCallback((seconds: number) => {
    const now = Date.now();
    setState({ until: now + Math.max(0, seconds) * 1000, now });
  }, []);

  const remaining = state.until ? Math.max(0, Math.ceil((state.until - state.now) / 1000)) : 0;
  return { remaining, start };
}

/** "42 seconds", "1 second" or, for long waits such as the hourly SMS code limit, "15 minutes". */
export function formatWait(seconds: number): string {
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} minutes`;
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}
