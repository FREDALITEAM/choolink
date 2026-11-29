/** One browser/device registration, exactly as the browser's PushManager.subscribe() returns it. */
export interface PushTarget { endpoint: string; p256dh: string; auth: string }

export interface PushMessage {
  /** JSON string shown by the service worker. Kept small: push services reject payloads above ~4 KB. */
  payload: string;
  /** Seconds the push service may hold the message while the device is offline. */
  ttlSeconds: number;
  /** "high" wakes a sleeping device immediately (approvals, overdue); "normal" may be batched by the OS to save battery. */
  urgency: "very-low" | "low" | "normal" | "high";
  /** Newer messages with the same topic replace an undelivered older one on the push service (max 32 URL-safe characters). */
  topic?: string;
}

/**
 * How a failed send should be treated:
 *  - GONE:      the browser unsubscribed or the registration expired (404/410), or it was made for a different VAPID key (403).
 *               The device is deactivated; retrying is pointless.
 *  - REJECTED:  the push service refused this message (400/413). Retrying the same message cannot succeed.
 *  - TRANSIENT: 429, 5xx, 401, timeout or network problem. Retry later with back-off.
 */
export type PushFailureKind = "GONE" | "REJECTED" | "TRANSIENT";

export class PushSendError extends Error {
  constructor(message: string, public readonly kind: PushFailureKind, public readonly statusCode?: number, public readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "PushSendError";
  }
}

export interface PushProvider {
  readonly name: string;
  /** Single attempt. Resolves when the push service accepted the message; throws PushSendError otherwise. */
  send(target: PushTarget, message: PushMessage): Promise<void>;
}
