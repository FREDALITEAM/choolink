"use client";

import { WifiOff } from "lucide-react";
import { formatTime } from "@/lib/format/dates";
import { getLastOnlineAt, useOnline } from "@/lib/hooks/useOnline";

/** Shown when the browser is offline or a request just failed at the network level. Never claims anything is up to date. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-navy px-4 py-2 text-center text-[13px] leading-[18px] font-semibold text-white"
    >
      <WifiOff size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
      You&apos;re offline. Showing what we had at {formatTime(new Date(getLastOnlineAt()))}. Changes
      are paused until you&apos;re back online.
    </div>
  );
}
