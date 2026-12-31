"use client";

import { useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dismissToast, getServerToasts, getToasts, subscribeToasts } from "@/lib/toast";

const TONE_CLASS = {
  success: "border-success bg-success-50 text-success",
  error: "border-danger bg-danger-50 text-danger",
  info: "border-info bg-info-50 text-info",
} as const;

const TONE_ICON = { success: CheckCircle2, error: AlertCircle, info: Info } as const;

/** Live region for feedback: bottom on mobile, bottom-right from 768px. Messages come from `toast` in `lib/toast`. */
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[var(--mobile-viewport-bottom-offset,0px)] z-50 flex flex-col items-center gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:items-end"
    >
      {items.map((item) => {
        const Icon = TONE_ICON[item.tone];
        return (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-[13px] leading-[18px] font-semibold shadow-raised",
              TONE_CLASS[item.tone],
            )}
          >
            <Icon size={20} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
            <span className="flex-1 text-ink">{item.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss message"
              className="-m-2.5 inline-flex size-11 shrink-0 items-center justify-center rounded-lg"
            >
              <X size={20} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
