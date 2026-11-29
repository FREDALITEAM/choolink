"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** The server's deadline as an ISO timestamp, for example `acceptBy` or `expiresAt`. */
  until: string;
  /** The server's clock when the data was fetched, so a wrong device clock does not skew the countdown. */
  serverNow?: string;
  /** What the countdown is for, announced with the time: "to accept this order". */
  purpose: string;
  onExpire?: () => void;
  className?: string;
};

const DANGER_SECONDS = 120;

function format(totalSeconds: number) {
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const ss = String(totalSeconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/** mm:ss to a server timestamp. Turns danger in the last two minutes; screen readers hear it once a minute. */
export function CountdownPill({ until, serverNow, purpose, onExpire, className }: Props) {
  // The clock is read after mount, never during render, so server and browser agree on the first paint.
  const [clock, setClock] = useState<{ now: number; offsetMs: number } | null>(null);

  useEffect(() => {
    const offsetMs = serverNow ? new Date(serverNow).getTime() - Date.now() : 0;
    const tick = () => setClock({ now: Date.now(), offsetMs });
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [serverNow]);

  const seconds = clock
    ? Math.max(0, Math.ceil((new Date(until).getTime() - (clock.now + clock.offsetMs)) / 1000))
    : null;
  const expired = seconds === 0;
  const urgent = seconds !== null && !expired && seconds <= DANGER_SECONDS;

  useEffect(() => {
    if (expired) onExpire?.();
  }, [expired, onExpire]);

  const minutes = seconds === null ? 0 : Math.ceil(seconds / 60);
  const announcement =
    seconds === null
      ? ""
      : expired
        ? `Time is up ${purpose}`
        : `${minutes} ${minutes === 1 ? "minute" : "minutes"} left ${purpose}`;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] leading-[18px] font-semibold tabular-nums",
        urgent || expired ? "bg-danger-50 text-danger" : "bg-warning-50 text-warning",
        className,
      )}
    >
      <Timer size={16} strokeWidth={1.75} aria-hidden />
      <span aria-hidden>
        {seconds === null ? "--:--" : expired ? "Time is up" : format(seconds)}
      </span>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </span>
  );
}
