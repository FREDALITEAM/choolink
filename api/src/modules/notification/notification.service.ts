import { createHash } from "crypto";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor } from "@/lib/auth/actor";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { rowsOf } from "@/lib/money/money";
import { PushService } from "@/lib/push/push.service";
import { dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";

interface NotificationRow { id: string; vendor_id: string | null; type: string; title: string; body: string; url: string | null; data: Record<string, unknown>; read_at: Date | null; created_at: Date }
const dto = (n: NotificationRow) => ({ id: n.id, vendorId: n.vendor_id, type: n.type, title: n.title, body: n.body, url: n.url, data: n.data, read: !!n.read_at, readAt: n.read_at, createdAt: n.created_at });

// Push endpoints are only accepted from the browser vendors' push services (protects against using ChooLink to call arbitrary URLs).
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com", "web.push.apple.com"];
function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return [...PUSH_HOSTS, ...env.pushExtraEndpointHosts].some((h) => host === h || host.endsWith(`.${h}`));
  } catch { return false; }
}

/** In-app notification centre (the record every person can always open) and the person's push devices. */
export const NotificationService = {
  async list(actor: Actor, q: { page: number; limit: number; skip: number; unreadOnly?: boolean; vendorId?: string }) {
    const db = await getDataSource();
    const args: unknown[] = [actor.userId];
    const where = ["user_id = $1"];
    if (q.unreadOnly) where.push("read_at IS NULL");
    if (q.vendorId) { args.push(q.vendorId); where.push(`vendor_id = $${args.length}`); }
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM notifications WHERE ${w}`, args))[0].n;
    const rows = rowsOf<NotificationRow>(await db.query(`SELECT * FROM notifications WHERE ${w} ORDER BY created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    const unread = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [actor.userId]))[0].n;
    return { items: rows.map(dto), meta: { ...buildPaginationMeta(total, q.page, q.limit), unread } };
  },

  async unreadCount(actor: Actor) {
    const db = await getDataSource();
    return { unread: rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [actor.userId]))[0].n };
  },

  async markRead(actor: Actor, id: string) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string }>(await db.query(`UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2 RETURNING id`, [id, actor.userId]));
    if (!r.length) throw Errors.notFound("Notification");
  },

  /**
   * A vendor opened or handled an order: mark that vendor's unread notifications about THIS order as read (they stay in history).
   * Only this person's notifications, only this store's, only this order's page, and only those created up to `snapshotAt`
   * (the moment the vendor's screen was loaded), so an alert that arrived afterwards stays unread. Safe to repeat.
   */
  async markOrderRead(actor: { userId: string; vendor: { vendorId: string } }, orderId: string, snapshotAt?: Date) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const own = rowsOf<{ id: string }>(await db.query(`SELECT id FROM orders WHERE id = $1 AND vendor_id = $2`, [orderId, vendorId]));
    if (!own.length) throw Errors.notFound("Order");
    const page = `/vendor/orders/${orderId}`;
    const rows = rowsOf<{ id: string }>(await db.query(
      `UPDATE notifications SET read_at = now()
        WHERE user_id = $1 AND vendor_id = $2 AND read_at IS NULL AND created_at <= LEAST(COALESCE($3::timestamptz, now()), now())
          AND (url = $4 OR url LIKE $4 || '?%' OR url LIKE $4 || '/%' OR url LIKE $4 || '#%')
        RETURNING id`, [actor.userId, vendorId, snapshotAt ?? null, page]));
    const unread = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [actor.userId]))[0].n;
    return { ids: rows.map((r) => r.id), count: rows.length, unread };
  },

  async markAllRead(actor: Actor) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string }>(await db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL RETURNING id`, [actor.userId]));
    return { marked: r.length };
  },

  /* ───── push devices ───── */
  pushConfig() {
    const s = PushService.status();
    return { enabled: s.enabled, publicKey: PushService.publicKey(), reason: s.reason ?? null };
  },

  async subscribe(actor: Actor, input: { endpoint: string; p256dh: string; auth: string; expiresAt: Date | null; userAgent?: string; deviceLabel: string | null }) {
    if (!allowedEndpoint(input.endpoint)) throw Errors.validation([{ field: "endpoint", message: "endpoint must be a browser push service URL" }]);
    const db = await getDataSource();
    const hash = createHash("sha256").update(input.endpoint).digest("hex");
    const row = await db.transaction(async (m) => {
      const r = rowsOf<{ id: string; created_at: Date }>(await m.query(
        `INSERT INTO push_subscriptions (user_id, session_id, endpoint, endpoint_hash, p256dh, auth, user_agent, device_label, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (endpoint_hash) DO UPDATE SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
             user_agent = EXCLUDED.user_agent, device_label = COALESCE(EXCLUDED.device_label, push_subscriptions.device_label), expires_at = EXCLUDED.expires_at,
             is_active = true, failure_count = 0, last_error = NULL, updated_at = now()
         RETURNING id, created_at`,
        [actor.userId, actor.sessionId, input.endpoint, hash, input.p256dh, input.auth, input.userAgent?.slice(0, 255) ?? null, input.deviceLabel, input.expiresAt]))[0];
      // Keep only the newest devices per person.
      await m.query(`DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2)`, [actor.userId, env.pushMaxDevicesPerUser]);
      return r;
    });
    return { id: row.id, deviceLabel: input.deviceLabel, createdAt: row.created_at, pushDeliverable: PushService.canDeliver() };
  },

  async devices(actor: Actor) {
    const db = await getDataSource();
    const rows = (await db.query(`SELECT id, device_label, user_agent, is_active, session_id, last_success_at, created_at FROM push_subscriptions WHERE user_id = $1 ORDER BY updated_at DESC`, [actor.userId])) as
      { id: string; device_label: string | null; user_agent: string | null; is_active: boolean; session_id: string | null; last_success_at: Date | null; created_at: Date }[];
    return rows.map((r) => ({ id: r.id, deviceLabel: r.device_label, userAgent: r.user_agent, isActive: r.is_active, current: r.session_id === actor.sessionId, lastSuccessAt: r.last_success_at, createdAt: r.created_at }));
  },

  async removeDevice(actor: Actor, id: string) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string }>(await db.query(`DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2 RETURNING id`, [id, actor.userId]));
    if (!r.length) throw Errors.notFound("Device");
  },

  async unsubscribe(actor: Actor, endpoint: string) {
    const db = await getDataSource();
    await db.query(`DELETE FROM push_subscriptions WHERE endpoint_hash = $1 AND user_id = $2`, [createHash("sha256").update(endpoint).digest("hex"), actor.userId]);
  },

  async sendTest(actor: Actor) {
    const db = await getDataSource();
    const n = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1 AND is_active`, [actor.userId]))[0].n;
    if (!n) throw appError(ErrorCodes.PUSH_NO_DEVICES, "This account has no device with notifications allowed", 409, "push_no_devices");
    const res = await db.transaction((m) => notify(m, { type: NotificationType.TEST, userIds: [actor.userId], title: "ChooLink notifications work", body: "You will hear from us here about your orders.",
      url: "/notifications", dedupeKey: `test:${Date.now()}`, push: { urgency: "high", ttlSeconds: 300 } }));
    dispatchAfterCommit();
    return { queued: res.push, pushDeliverable: PushService.canDeliver() };
  },

  /** Operator view of delivery health (push, SMS). */
  async health() {
    const db = await getDataSource();
    const sms = (await db.query(`SELECT status, count(*)::int AS n FROM sms_messages WHERE created_at > now() - interval '24 hours' GROUP BY status`)) as { status: string; n: number }[];
    const push = (await db.query(`SELECT status, count(*)::int AS n FROM push_notifications WHERE created_at > now() - interval '24 hours' GROUP BY status`)) as { status: string; n: number }[];
    const failedSms = (await db.query(`SELECT id, to_phone, event_type, last_error, created_at FROM sms_messages WHERE status = 'FAILED' ORDER BY created_at DESC LIMIT 20`)) as Record<string, unknown>[];
    const toMap = (rows: { status: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r.status, r.n]));
    return { push: { ...PushService.status(), last24h: toMap(push) }, sms: { provider: process.env.SMS_PROVIDER ?? "console", last24h: toMap(sms),
      recentFailures: failedSms.map((f) => ({ ...f, to_phone: String(f.to_phone).replace(/^(\+233\d{2})\d{4}/, "$1••••") })) } };
  },
};
