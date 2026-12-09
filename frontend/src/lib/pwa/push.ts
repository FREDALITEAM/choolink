"use client";

import { api } from "@/lib/api/client";
import { getRegistration } from "./serviceWorker";

// mirrors NotificationService.pushConfig() in notification.service.ts (GET /push/config)
export type PushConfigDto = { enabled: boolean; publicKey: string | null; reason: string | null };

// mirrors NotificationService.devices()
export type PushDeviceDto = {
  id: string;
  deviceLabel: string | null;
  userAgent: string | null;
  isActive: boolean;
  current: boolean;
  lastSuccessAt: string | null;
  createdAt: string;
};

export const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

export const pushPermission = (): NotificationPermission | "unsupported" =>
  pushSupported() ? Notification.permission : "unsupported";

/** "Chrome on Android", "Safari on iPhone": a label the person recognises in their device list. */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /iPad/.test(ua)
        ? "iPad"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "this device";
  return `${browser} on ${os}`;
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

export class PushSetupError extends Error {}

/** The browser's push service can fail to answer (no connection to it); never leave the button spinning. */
function withTimeout<T>(promise: Promise<T>, ms = 20_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        reject(
          new PushSetupError(
            "Your browser couldn't reach its notification service. Check your connection and try again.",
          ),
        ),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

const SAVED_SUBSCRIPTION_KEY = "cl_push_subscription";
const DISABLED_SUBSCRIPTION_KEY = "cl_push_disabled";
type SavedSubscription = { userId: string | null; endpoint: string };
const syncedUsers = new Set<string>();
const syncPromises = new Map<string, Promise<void>>();

function readSavedSubscription(): SavedSubscription | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SAVED_SUBSCRIPTION_KEY) ?? "null");
    if (
      typeof value === "object" &&
      value !== null &&
      "endpoint" in value &&
      typeof value.endpoint === "string" &&
      "userId" in value &&
      (typeof value.userId === "string" || value.userId === null)
    ) {
      return { userId: value.userId, endpoint: value.endpoint };
    }
  } catch {
    return null;
  }
  return null;
}

function saveSubscription(userId: string | null, endpoint: string): void {
  try {
    localStorage.setItem(SAVED_SUBSCRIPTION_KEY, JSON.stringify({ userId, endpoint }));
  } catch {
    // The API registration still succeeds; without storage, the next startup will safely upsert it again.
  }
}

function clearSavedSubscription(): void {
  try {
    localStorage.removeItem(SAVED_SUBSCRIPTION_KEY);
  } catch {
    // The browser subscription is still removed when storage is unavailable.
  }
}

function pushDisabled(): boolean {
  try {
    return localStorage.getItem(DISABLED_SUBSCRIPTION_KEY) === "1";
  } catch {
    return false;
  }
}

function setPushDisabled(disabled: boolean): void {
  try {
    if (disabled) localStorage.setItem(DISABLED_SUBSCRIPTION_KEY, "1");
    else localStorage.removeItem(DISABLED_SUBSCRIPTION_KEY);
  } catch {
    // Permission and subscription state remain authoritative if storage is unavailable.
  }
}

async function getOrCreateSubscription(
  registration: ServiceWorkerRegistration,
  config: PushConfigDto,
): Promise<PushSubscription> {
  const existing = await withTimeout(registration.pushManager.getSubscription());
  if (existing) return existing;
  return withTimeout(
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(config.publicKey!),
    }),
  );
}

async function saveOnServer(subscription: PushSubscription, userId: string | null): Promise<void> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new PushSetupError(
      "Your browser returned an incomplete notification subscription. Please try again.",
    );
  }
  await api.post("push/subscriptions", {
    body: {
      endpoint: json.endpoint,
      keys: json.keys,
      expirationTime: json.expirationTime ?? null,
      deviceLabel: deviceLabel(),
    },
  });
  saveSubscription(userId, json.endpoint);
}

/**
 * Asks for permission (call this from a tap, never on page load), subscribes with ChooLink's VAPID key and registers the
 * device with the API.
 */
export async function enablePush(
  config: PushConfigDto,
  userId: string | null = null,
): Promise<void> {
  if (!pushSupported()) throw new PushSetupError("This browser can't receive notifications.");
  if (!config.enabled || !config.publicKey)
    throw new PushSetupError("Notifications aren't available right now.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new PushSetupError(
      permission === "denied"
        ? "Notifications are blocked for ChooLink in this browser. Allow them in the site settings, then try again."
        : "You didn't allow notifications.",
    );
  }
  const registration = await getRegistration();
  if (!registration)
    throw new PushSetupError(
      "ChooLink couldn't finish setting up notifications in this browser. Check your connection and try again.",
    );
  await saveOnServer(await getOrCreateSubscription(registration, config), userId);
  setPushDisabled(false);
}

/**
 * Reconciles an already granted permission at startup without asking again. It retries the API registration when the
 * browser subscription or signed-in account differs from the last successful registration.
 */
export async function syncPushSubscription(config: PushConfigDto, userId: string): Promise<void> {
  if (
    !pushSupported() ||
    Notification.permission !== "granted" ||
    !config.enabled ||
    !config.publicKey ||
    !userId ||
    pushDisabled() ||
    syncedUsers.has(userId)
  ) {
    return;
  }
  const inFlight = syncPromises.get(userId);
  if (inFlight) return inFlight;

  const sync = (async () => {
    const registration = await getRegistration();
    if (!registration)
      throw new PushSetupError("The notification service worker is not ready yet.");
    const subscription = await getOrCreateSubscription(registration, config);
    if (!subscription.endpoint)
      throw new PushSetupError("Your browser returned an incomplete notification subscription.");
    const saved = readSavedSubscription();
    if (saved?.userId !== userId || saved.endpoint !== subscription.endpoint) {
      await saveOnServer(subscription, userId);
    }
    syncedUsers.add(userId);
  })();
  syncPromises.set(userId, sync);
  try {
    await sync;
  } finally {
    syncPromises.delete(userId);
  }
}

/** Stops notifications on this device. Logout uses best-effort mode so stale endpoints cannot block sign-out. */
export async function disablePush(options: { bestEffort?: boolean } = {}): Promise<void> {
  try {
    let subscription: PushSubscription | null;
    if (options.bestEffort) {
      if (!pushSupported()) {
        clearSavedSubscription();
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      subscription = registration ? await registration.pushManager.getSubscription() : null;
    } else {
      subscription = await currentSubscription();
    }
    if (!subscription) {
      clearSavedSubscription();
      if (!options.bestEffort) setPushDisabled(true);
      return;
    }

    const endpoint = subscription.endpoint;
    if (!options.bestEffort) {
      await api.post("push/unsubscribe", { body: { endpoint } });
      await subscription.unsubscribe();
      setPushDisabled(true);
    } else {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2_000);
      const serverRemoval = api
        .post("push/unsubscribe", {
          body: { endpoint },
          signal: controller.signal,
          noRedirect: true,
        })
        .catch((error: unknown) => {
          console.error("Could not remove this device's push subscription during logout.", error);
        })
        .finally(() => clearTimeout(timeout));
      const localRemoval = subscription.unsubscribe().catch((error: unknown) => {
        console.error("Could not unsubscribe this browser from push during logout.", error);
      });
      await Promise.all([serverRemoval, localRemoval]);
    }
    clearSavedSubscription();
    syncedUsers.clear();
  } catch (error) {
    if (!options.bestEffort) throw error;
    console.error("Could not unsubscribe this browser from push during logout.", error);
  }
}
