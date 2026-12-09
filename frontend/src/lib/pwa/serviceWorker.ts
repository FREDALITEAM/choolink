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

let serwist: Serwist | null = null;
let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let updateListenerAdded = false;

/**
 * Registers the worker once. New versions install and take over silently (the worker skips waiting); the page is never
 * reloaded for an update, so nothing typed or in progress is lost. The next full page load runs the new version.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!swEnabled()) return Promise.resolve(null);
  if (registrationPromise) return registrationPromise;

  serwist = new Serwist(SW_URL, { scope: "/", type: "classic" });
  if (!updateListenerAdded) {
    // Look for a new version when the app comes back to the foreground.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void serwist?.update();
    });
    updateListenerAdded = true;
  }

  const instance = serwist;
  registrationPromise = instance
    .register()
    .then((registration) => registration ?? null)
    .catch((error: unknown) => {
      if (serwist === instance) {
        serwist = null;
        registrationPromise = null;
      }
      throw error;
    });
  return registrationPromise;
}

/** The active registration, or null when there is no worker (development, unsupported browser). */
export async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!swEnabled()) return null;
  const registration = await registerServiceWorker();
  if (!registration) return null;
  if (registration.active) return registration;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ]);
}
