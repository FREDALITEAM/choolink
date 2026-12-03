import type { EntityManager } from "typeorm";
import { env } from "@/config/env";
import { parseGhanaPhone } from "@/lib/phone/ghanaPhone";

export interface QueueSmsInput {
  to: string;
  body: string;
  kind?: "OTP" | "TRANSACTIONAL";
  eventType: string;
  userId?: string | null;
  orderId?: string | null;
  /** Same key twice queues nothing the second time (a replayed webhook or a retried job never sends two SMS). */
  dedupeKey?: string;
}

/**
 * SMS outbox, written INSIDE the business transaction: the event and its SMS commit or roll back together. The SMS provider is only
 * contacted later by the dispatcher (right after commit, and by the cron job as a safety net). SMS is always on for ChooLink.
 * Numbers that are not valid Ghana numbers are ignored (there is nothing to send to). Returns true when a row was queued.
 */
/** Anything that looks like a web address or domain. */
const LINKISH = /\b(?:https?:\/\/|www\.)[^\s"'<>]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|gh|io|ly|co|me|info|xyz|app|link|site|online|top|biz|shop|club|live|click|vip|cc|tk|ml|ga|cf|gq|ru|cn|in|ng)(?:\/[^\s"'<>]*)?\b/gi;

/**
 * SMS go out under ChooLink's sender ID and some include text people typed (names, thank-you messages, reasons, landmarks). Links in
 * that text could be used for phishing, so every web address that is not ChooLink's own site is replaced. Our own links stay intact.
 */
export function neutralizeForeignLinks(body: string): string {
  let own: string | null = null;
  try { own = new URL(env.frontendUrl).host.toLowerCase(); } catch { own = null; }
  return body.replace(LINKISH, (match) => {
    const host = match.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
    return own && (host === own || host.endsWith(`.${own}`)) ? match : "[link removed]";
  });
}

export async function queueSms(m: EntityManager, input: QueueSmsInput): Promise<boolean> {
  const p = parseGhanaPhone(input.to);
  if (!p.ok) return false;
  const kind = input.kind ?? "TRANSACTIONAL";
  // A one-time code must never be sent twice by a retry (the second code would confuse people), so OTPs get one attempt plus one retry
  // only when the provider clearly refused before sending.
  const maxAttempts = kind === "OTP" ? 2 : env.smsMaxAttempts;
  const rows = (await m.query(
    `INSERT INTO sms_messages (to_phone, body, kind, event_type, user_id, order_id, max_attempts, dedupe_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [p.e164, (kind === "OTP" ? input.body : neutralizeForeignLinks(input.body)).slice(0, 918), kind, input.eventType, input.userId ?? null, input.orderId ?? null, maxAttempts, input.dedupeKey ?? null])) as { id: string }[];
  return rows.length > 0;
}
