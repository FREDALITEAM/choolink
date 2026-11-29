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
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new PushSetupError(
              "Your browser couldn't reach its notification service. Check your connection and try again.",
            ),
          ),
        ms,
      ),
    ),
  ]);
}

/**
 * Asks for permission (call this from a tap, never on page load), subscribes with ChooLink's VAPID key and registers the
 * device with the API.
 */
export async function enablePush(config: PushConfigDto): Promise<void> {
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
      "ChooLink isn't fully installed in this browser yet. Reload the page and try again.",
    );
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await withTimeout(
      registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(config.publicKey),
      }),
    ));
  const json = subscription.toJSON();
  await api.post("push/subscriptions", {
    body: {
      endpoint: json.endpoint,
      keys: json.keys,
      expirationTime: json.expirationTime ?? null,
      deviceLabel: deviceLabel(),
    },
  });
}

/** Stops notifications on this device: removes it from ChooLink, then from the browser. */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api.post("push/unsubscribe", { body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}
