import { env } from "@/config/env";
import { PushSendError, type PushMessage, type PushProvider, type PushTarget } from "../pushProvider";

interface WebPushLib {
  setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  sendNotification(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, options: { TTL: number; urgency: PushMessage["urgency"]; topic?: string; timeout: number }): Promise<unknown>;
}

let lib: Promise<WebPushLib> | null = null;
/** Loaded lazily so the app starts (and `next build` runs) even when push is switched off. */
function load(): Promise<WebPushLib> {
  lib ??= import("web-push").then((mod) => {
    const wp = ((mod as unknown as { default?: WebPushLib }).default ?? (mod as unknown as WebPushLib));
    wp.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    return wp;
  });
  return lib;
}

/** Maps a web-push failure to the policy in PushFailureKind. */
export function classifyWebPushError(err: unknown): PushSendError {
  const e = err as { statusCode?: number; body?: string; message?: string; headers?: Record<string, string> };
  const status = typeof e?.statusCode === "number" ? e.statusCode : undefined;
  const detail = `${e?.message ?? "Push failed"}${e?.body ? ` – ${String(e.body).slice(0, 120)}` : ""}`.slice(0, 300);
  if (status === undefined) return new PushSendError(detail, "TRANSIENT");              // timeout, DNS, connection reset
  if (status === 404 || status === 410) return new PushSendError(detail, "GONE", status); // unsubscribed or expired
  if (status === 403) return new PushSendError(detail, "GONE", status);                  // registered for another VAPID key
  if (status === 400 || status === 413) return new PushSendError(detail, "REJECTED", status);
  const retryAfter = Number(e?.headers?.["retry-after"]);
  return new PushSendError(detail, "TRANSIENT", status, Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 3600) : undefined); // 401, 429, 5xx
}

export const webPushProvider: PushProvider = {
  name: "webpush",
  async send(target: PushTarget, message: PushMessage) {
    const wp = await load();
    try {
      await wp.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, message.payload, {
        TTL: message.ttlSeconds, urgency: message.urgency, topic: message.topic, timeout: env.pushTimeoutMs,
      });
    } catch (err) {
      throw classifyWebPushError(err);
    }
  },
};
