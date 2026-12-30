"use client";

import { useSyncExternalStore } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" | string }>;
};

const VISITS = "cl_visits";
const ORDERED = "cl_ordered";
const ENGAGED = "cl_install_engaged";
const INSTALLED = "cl_install_dismissed";
const SNOOZE_UNTIL = "cl_install_snooze_until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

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
let justInstalledFlag = false;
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
    justInstalledFlag = true;
    write(INSTALLED, "installed");
    changed();
  });
}

function isSnoozed(): boolean {
  const until = Number(read(SNOOZE_UNTIL) ?? 0);
  if (Number.isFinite(until) && until > Date.now()) return true;
  return false;
}

function snooze(days = 7) {
  write(SNOOZE_UNTIL, String(Date.now() + days * 24 * 60 * 60 * 1000));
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

/** Marks that the visitor has browsed enough (e.g. a few seconds or opened a meal/explore) to offer install. */
export function markInstallEngaged() {
  if (read(ENGAGED) === "1") return;
  write(ENGAGED, "1");
  changed();
}

/** Called after an order is placed: from then on the install prompt may show. */
export function markOrdered() {
  write(ORDERED, "1");
  write(ENGAGED, "1");
  changed();
}

export function dismissInstall() {
  snooze(7);
  changed();
}

export function acknowledgeJustInstalled() {
  justInstalledFlag = false;
  changed();
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferred) return "unavailable";
  const promptEvent = deferred;
  deferred = null;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice.catch(() => ({ outcome: "dismissed" }));
  if (choice.outcome === "accepted") {
    justInstalledFlag = true;
    write(INSTALLED, "installed");
  } else {
    snooze(7);
  }
  changed();
  return choice.outcome === "accepted" ? "accepted" : "dismissed";
}

const isIos = () =>
  (/iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
  !("MSStream" in window);

const isIosSafari = () =>
  isIos() &&
  /Safari/i.test(navigator.userAgent) &&
  !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|WhatsApp|Instagram|FBAN|FBAV|BytedanceWebview|TikTok/i.test(
    navigator.userAgent,
  );

const isInAppBrowser = () =>
  /WhatsApp|Instagram|FBAN|FBAV|FB_IAB|BytedanceWebview|Musical_ly|TikTok/i.test(
    navigator.userAgent,
  );

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export type InstallOffer = "prompt" | "ios" | null;

export type InstallState = {
  offer: InstallOffer;
  canNativeInstall: boolean;
  isIosSafari: boolean;
  isStandalone: boolean;
  inAppBrowser: boolean;
  justInstalled: boolean;
};

function computeOffer(): InstallOffer {
  if (isStandalone() || read(INSTALLED) === "installed" || isSnoozed()) return null;
  const earned =
    Number(read(VISITS) ?? 0) >= 2 || read(ORDERED) === "1" || read(ENGAGED) === "1";
  if (!earned) return null;
  if (deferred) return "prompt";
  if (isIosSafari()) return "ios";
  return null;
}

function computeState(): InstallState {
  const standalone = isStandalone();
  return {
    offer: computeOffer(),
    canNativeInstall: Boolean(deferred) && !standalone,
    isIosSafari: isIosSafari() && !standalone,
    isStandalone: standalone,
    inAppBrowser: isInAppBrowser() && !standalone && !isSnoozed(),
    justInstalled: justInstalledFlag,
  };
}

let cachedOffer: { version: number; value: InstallOffer } = { version: -1, value: null };
let cachedState: { version: number; value: InstallState } = {
  version: -1,
  value: {
    offer: null,
    canNativeInstall: false,
    isIosSafari: false,
    isStandalone: false,
    inAppBrowser: false,
    justInstalled: false,
  },
};

const SERVER_STATE: InstallState = {
  offer: null,
  canNativeInstall: false,
  isIosSafari: false,
  isStandalone: false,
  inAppBrowser: false,
  justInstalled: false,
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** What to offer right now: the browser's install prompt, the iOS hint, or nothing. */
export function useInstallOffer(): InstallOffer {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (cachedOffer.version !== version) cachedOffer = { version, value: computeOffer() };
      return cachedOffer.value;
    },
    () => null,
  );
}

/** Full install capability & post-install state for banners and Account settings. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (cachedState.version !== version) cachedState = { version, value: computeState() };
      return cachedState.value;
    },
    () => SERVER_STATE,
  );
}

export const INSTALL_SNOOZE_MS = SNOOZE_MS;
