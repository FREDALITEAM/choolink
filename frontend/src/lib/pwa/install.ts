"use client";

import { useSyncExternalStore } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

const VISITS = "cl_visits";
const ORDERED = "cl_ordered";
const DISMISSED = "cl_install_dismissed";
const IOS_HINT = "cl_ios_hint_shown";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage the card simply may show again.
  }
};

let deferred: InstallPromptEvent | null = null;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  for (const l of listeners) l();
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    write(DISMISSED, "installed");
    changed();
  });
}

/** One visit per browser session. */
export function recordVisit() {
  try {
    if (sessionStorage.getItem("cl_visit_counted")) return;
    sessionStorage.setItem("cl_visit_counted", "1");
  } catch {
    return;
  }
  write(VISITS, String(Number(read(VISITS) ?? 0) + 1));
  changed();
}

/** Called after an order is placed: from then on the install card may show. */
export function markOrdered() {
  write(ORDERED, "1");
  changed();
}

export function dismissInstall() {
  write(DISMISSED, "1");
  if (isIos()) write(IOS_HINT, "1");
  changed();
}

export async function promptInstall() {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice.catch(() => undefined);
  deferred = null;
  write(DISMISSED, "1");
  changed();
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !("MSStream" in window);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export type InstallOffer = "prompt" | "ios" | null;

function offer(): InstallOffer {
  if (isStandalone() || read(DISMISSED)) return null;
  const earned = Number(read(VISITS) ?? 0) >= 2 || read(ORDERED) === "1";
  if (!earned) return null;
  if (deferred) return "prompt";
  if (isIos() && !read(IOS_HINT)) return "ios";
  return null;
}

let cached: { version: number; value: InstallOffer } = { version: -1, value: null };

/** What to offer right now: the browser's install prompt, the iOS hint, or nothing. */
export function useInstallOffer(): InstallOffer {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => {
      if (cached.version !== version) cached = { version, value: offer() };
      return cached.value;
    },
    () => null,
  );
}
