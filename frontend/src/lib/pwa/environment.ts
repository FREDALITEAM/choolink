"use client";

import { useSyncExternalStore } from "react";

export type PlatformKind = "android" | "ios" | "other";
export type InAppBrowserKind = "whatsapp" | "instagram" | "facebook" | "tiktok" | null;

export type BrowserEnvironment = {
  platform: PlatformKind;
  inAppBrowser: InAppBrowserKind;
  isIosSafari: boolean;
  isMobile: boolean;
};

const SERVER_ENV: BrowserEnvironment = {
  platform: "other",
  inAppBrowser: null,
  isIosSafari: false,
  isMobile: false,
};

function subscribeStandalone(notify: () => void) {
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function readStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** True when launched from the home screen (Android APK/TWA, Chrome standalone, or iOS home screen). */
export function useIsStandalone(): boolean {
  return useSyncExternalStore(subscribeStandalone, readStandalone, () => false);
}

let cachedEnv: BrowserEnvironment | null = null;
const noopSubscribe = () => () => {};

function detectEnvironment(): BrowserEnvironment {
  if (cachedEnv) return cachedEnv;
  const ua = navigator.userAgent;
  const isIos =
    (/iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
    !("MSStream" in window);
  const isAndroid = /android/i.test(ua);
  const platform: PlatformKind = isAndroid ? "android" : isIos ? "ios" : "other";
  const inAppBrowser: InAppBrowserKind = /WhatsApp/i.test(ua)
    ? "whatsapp"
    : /Instagram/i.test(ua)
      ? "instagram"
      : /FBAN|FBAV|FB_IAB/i.test(ua)
        ? "facebook"
        : /BytedanceWebview|Musical_ly|TikTok/i.test(ua)
          ? "tiktok"
          : null;
  const isIosSafari =
    isIos &&
    /Safari/i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua) &&
    inAppBrowser === null;

  cachedEnv = {
    platform,
    inAppBrowser,
    isIosSafari,
    isMobile: isAndroid || isIos || /Mobi/i.test(ua),
  };
  return cachedEnv;
}

export function useBrowserEnvironment(): BrowserEnvironment {
  return useSyncExternalStore(noopSubscribe, detectEnvironment, () => SERVER_ENV);
}

/** Gentle native-like vibration on Android/supporting devices, respecting reduced-motion preference. */
export function haptic(kind: "light" | "medium" | "success" = "light") {
  if (typeof window === "undefined" || !("vibrate" in navigator)) return;
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (kind === "light") navigator.vibrate(8);
    else if (kind === "medium") navigator.vibrate(16);
    else navigator.vibrate([12, 35, 18]);
  } catch {
    // Vibration can be blocked before a user gesture or by device settings.
  }
}

/** Syncs the home-screen app icon badge count when supported (Android, macOS/Windows PWAs). */
export function syncAppBadge(count: number) {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (count > 0) {
    void nav.setAppBadge?.(count).catch(() => undefined);
  } else {
    void nav.clearAppBadge?.().catch(() => undefined);
  }
}
