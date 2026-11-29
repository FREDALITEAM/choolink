import type { EntityManager } from "typeorm";
import { env } from "@/config/env";
import { queueSms } from "./smsOutbox";
import { triggerSmsDispatch } from "./smsDispatcher";
import { triggerPushDispatch } from "@/lib/push/pushDispatcher";
import type { NotificationTypeName, PushUrgency } from "./types";

export interface NotifyInput {
  type: NotificationTypeName;
  userIds: string[];
  /** Set for vendor-workspace notifications so the vendor dashboard can filter them. */
  vendorId?: string | null;
  title: string;
  body: string;
  /** Path in the PWA opened when the notification is tapped (e.g. /orders/<id>). */
  url: string;
  data?: Record<string, unknown>;
  /** Identifies this occurrence (e.g. `order-paid:<orderId>`); with the user id it makes repeats harmless. */
  dedupeKey: string;
  push?: { urgency?: PushUrgency; ttlSeconds?: number; topic?: string } | false;
  /** Optional SMS copies (vendors get new orders by SMS; customers get the key moments). */
  sms?: { to: (string | null | undefined)[]; body: string; orderId?: string | null };
}

/** URL-safe collapse key, at most 32 characters, derived from an id. */
export const topicFor = (prefix: string, id: string) => `${prefix}${id.replace(/-/g, "")}`.slice(0, 32);

/**
 * The one way the system tells people something. Runs INSIDE the business transaction:
 *  1. an in-app notification per recipient (always: this is the record a person can open in the app at any time);
 *  2. a push message per active device of each recipient (devices of ended sessions are skipped);
 *  3. optional SMS copies, through the SMS outbox.
 * Delivery happens after commit (call dispatchAfterCommit()) and again from the cron job. Repeating a call with the same dedupeKey
 * creates nothing new, so replayed webhooks and retried jobs never double-notify.
 */
export async function notify(m: EntityManager, input: NotifyInput): Promise<{ inApp: number; push: number; sms: number }> {
  const userIds = [...new Set(input.userIds.filter(Boolean))];
  let inApp = 0, push = 0, sms = 0;
  if (userIds.length) {
    const rows = (await m.query(
      `INSERT INTO notifications (user_id, vendor_id, type, title, body, url, data, dedupe_key)
       SELECT u, $2::uuid, $3, $4, $5, $6, $7::jsonb, left($8 || ':' || u::text, 160) FROM unnest($1::uuid[]) AS u
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id, user_id`,
      [userIds, input.vendorId ?? null, input.type, input.title.slice(0, 120), input.body.slice(0, 500), input.url, JSON.stringify(input.data ?? {}), input.dedupeKey])) as { id: string; user_id: string }[];
    inApp = rows.length;

    if (input.push !== false && rows.length) {
      const p = input.push ?? {};
      const pushed = (await m.query(
        `INSERT INTO push_notifications (user_id, subscription_id, notification_id, event_type, title, body, url, data, topic, urgency, ttl_seconds, max_attempts, dedupe_key)
         SELECT n.user_id, ps.id, n.id, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, left(ps.id::text || ':' || $11, 140)
           FROM unnest($1::uuid[], $12::uuid[]) AS n(id, user_id)
           JOIN push_subscriptions ps ON ps.user_id = n.user_id AND ps.is_active AND (ps.expires_at IS NULL OR ps.expires_at > now())
           LEFT JOIN user_sessions us ON us.id = ps.session_id
          WHERE us.id IS NULL OR (us.revoked_at IS NULL AND us.expires_at > now())
         ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
        [rows.map((r) => r.id), input.type, input.title.slice(0, 120), input.body.slice(0, 500), input.url, JSON.stringify(input.data ?? {}),
         p.topic ?? null, p.urgency ?? "normal", p.ttlSeconds ?? 6 * 3600, env.pushMaxAttempts, input.dedupeKey, rows.map((r) => r.user_id)])) as { id: string }[];
      push = pushed.length;
    }
  }
  if (input.sms) {
    const phones = [...new Set(input.sms.to.filter((x): x is string => !!x))];
    for (const to of phones) {
      if (await queueSms(m, { to, body: input.sms.body, eventType: input.type, orderId: input.sms.orderId ?? null, dedupeKey: `${input.dedupeKey}:${to}` })) sms += 1;
    }
  }
  return { inApp, push, sms };
}

/** Kick the SMS and push workers once the transaction that queued messages has committed. Never throws. */
export function dispatchAfterCommit(): void {
  triggerSmsDispatch();
  triggerPushDispatch();
}

/** Everyone who works for a vendor (owner and staff): they all see new orders. */
export async function vendorMemberIds(m: EntityManager, vendorId: string): Promise<string[]> {
  const rows = (await m.query(
    `SELECT vm.user_id FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL WHERE vm.vendor_id = $1`,
    [vendorId])) as { user_id: string }[];
  return rows.map((r) => r.user_id);
}

/** Active administrators holding one of the permissions (for operational alerts). */
export async function adminIdsWith(m: EntityManager, permissionCodes: string[]): Promise<string[]> {
  const rows = (await m.query(
    `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.is_active
       JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
      WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND p.code = ANY($1::text[])`, [permissionCodes])) as { id: string }[];
  return rows.map((r) => r.id);
}
