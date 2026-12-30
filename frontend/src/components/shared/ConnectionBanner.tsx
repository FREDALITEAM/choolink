"use client";

import { useEffect, useRef, useState } from "react";
import { Snail, WifiOff, X } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { formatTime } from "@/lib/format/dates";
import {
  acknowledgeRecovery,
  checkNow,
  getLastOnlineAt,
  useConnection,
} from "@/lib/hooks/useOnline";
import { toast } from "@/lib/toast";

/**
 * Tells people about their connection, honestly and without nagging:
 *  - offline: a bar that stays until ChooLink is reachable again, with "Try again" (the app also re-checks by itself);
 *  - slow: a bar while responses are slow, which can be dismissed for that slow spell;
 *  - changes (connection lost, back online) are also announced as a toast, so they are seen when scrolled down.
 * Never claims anything is up to date.
 */
export function ConnectionBanner() {
  const { online, slow, recoveredAt, checking } = useConnection();
  const [slowDismissed, setSlowDismissed] = useState(false);
  const wasOnline = useRef(online);

  useEffect(() => {
    if (wasOnline.current && !online) {
      toast.info("You're offline. We'll reconnect as soon as your connection is back.");
    }
    wasOnline.current = online;
  }, [online]);

  useEffect(() => {
    if (recoveredAt === null) return;
    toast.success("You're back online.");
    acknowledgeRecovery();
  }, [recoveredAt]);

  // A new slow spell shows the notice again even if the last one was dismissed.
  const [slowSeen, setSlowSeen] = useState(slow);
  if (slow !== slowSeen) {
    setSlowSeen(slow);
    if (!slow) setSlowDismissed(false);
  }

  if (!online) {
    return (
      <div role="status" className="bg-brand-navy px-4 py-2 text-[13px] leading-[18px] text-white">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3">
          <WifiOff size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-gold" />
          <p className="min-w-0 flex-1">
            <span className="font-bold">You&apos;re offline.</span> Showing what we had at{" "}
            {formatTime(new Date(getLastOnlineAt()))}. Changes are paused until you&apos;re back.
          </p>
          <button
            type="button"
            onClick={() => void checkNow()}
            disabled={checking}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/40 px-3 text-[13px] font-semibold text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-70"
          >
            {checking ? <Spinner className="size-3.5" /> : null}
            {checking ? "Checking…" : "Try again"}
          </button>
        </div>
      </div>
    );
  }

  if (slow && !slowDismissed) {
    return (
      <div
        role="status"
        className="border-b border-warning/20 bg-warning-50 px-4 py-2 text-[13px] leading-[18px] text-warning"
      >
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3">
          <Snail size={18} strokeWidth={1.75} aria-hidden className="shrink-0" />
          <p className="min-w-0 flex-1">
            <span className="font-bold">Slow connection.</span> ChooLink may take a little longer to
            load.
          </p>
          <button
            type="button"
            onClick={() => setSlowDismissed(true)}
            aria-label="Hide the slow connection notice"
            className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-warning/10 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
