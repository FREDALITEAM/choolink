"use client";

import { Serwist } from "@serwist/window";

export const SW_URL = "/serwist/sw.js";

/**
 * The worker is registered in production builds only. In development it would serve cached marketplace pages over hot
 * reloads; set NEXT_PUBLIC_SW_DEV=1 to try it there anyway.
 */
export const swEnabled = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  (process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_SW_DEV === "1");

type State = { waiting: boolean };
let state: State = { waiting: false };
let serwist: Serwist | null = null;
let userAskedToUpdate = false;
const listeners = new Set<() => void>();
const emit = (next: State) => {
  state = next;
  for (const l of listeners) l();
};

export const subscribeSw = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const getSwState = () => state;
const SERVER_STATE: State = { waiting: false };
export const getServerSwState = () => SERVER_STATE;

/** Registers the worker once. A new version waits; the page offers "Refresh" instead of reloading by itself. */
export function registerServiceWorker() {
  if (serwist || !swEnabled()) return;
  serwist = new Serwist(SW_URL, { scope: "/", type: "classic" });
  serwist.addEventListener("waiting", () => emit({ waiting: true }));
  serwist.addEventListener("controlling", () => {
    // Only reload when the person pressed Refresh; a first install or another tab's update never reloads this page.
    if (userAskedToUpdate) window.location.reload();
  });
  void serwist.register();
  // Look for a new version when the app comes back to the foreground.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void serwist?.update();
  });
}

export function applyUpdate() {
  userAskedToUpdate = true;
  serwist?.messageSkipWaiting();
}

/** The active registration, or null when there is no worker (development, unsupported browser). */
export async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!swEnabled()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  if (registration.active) return registration;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ]);
}
