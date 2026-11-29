"use client";

import { useSyncExternalStore } from "react";
import { Info, X } from "lucide-react";

const STORAGE_KEY = "cl:maintenance-dismissed";
const EVENT = "cl:maintenance-dismissed-change";

function read(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(EVENT, notify);
  return () => window.removeEventListener(EVENT, notify);
}

type Props = {
  /** The `maintenance.banner` text from `GET /config`. Nothing is shown when it is empty. */
  message: string | null | undefined;
};

/** A dismissible notice from the platform settings. Dismissal lasts for the browser session. */
export function MaintenanceBanner({ message }: Props) {
  const dismissed = useSyncExternalStore(subscribe, read, () => message ?? null);
  if (!message || dismissed === message) return null;

  function dismiss() {
    try {
      sessionStorage.setItem(STORAGE_KEY, message ?? "");
    } catch {
      // Private mode: the banner simply comes back on the next page load.
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <div role="status" className="flex items-start gap-3 bg-warning-50 px-4 py-2 text-warning">
      <Info size={18} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
      <p className="flex-1 text-[13px] leading-[18px] font-semibold">{message}</p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss notice"
        className="-my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-warning/10 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <X size={18} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
