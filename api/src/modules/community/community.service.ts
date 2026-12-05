import { env } from "@/config/env";
import { EmailService } from "@/lib/email/email.service";
import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { adminIdsWith, dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { PaymentService } from "@/modules/payment/payment.service";
import { orderFeeSummary } from "@/modules/payment/serviceFee";

interface CommunityRow {
  id: string; order_id: string; requester_user_id: string; display_name: string; story: string | null; status: string; moderation_status: string; funding_model: string;
  target_pesewas: number; funded_pesewas: number; report_count: number; reserved_until: Date | null; expires_at: Date; funded_at: Date | null; created_at: Date;
  moderation_note?: string | null;
}
interface FeedRow extends CommunityRow { vendor_name: string; vendor_area: string; vendor_town: string; fulfilment: string; meal_summary: string; image_key: string | null; item_count: number }

const FEED_SELECT = `SELECT cr.*, o.vendor_name, v.area AS vendor_area, v.town AS vendor_town, o.fulfilment,
    (SELECT string_agg(oi.quantity || ' × ' || oi.meal_name, ', ' ORDER BY oi.sort_order) FROM order_items oi WHERE oi.order_id = o.id) AS meal_summary,
    (SELECT oi.image_key FROM order_items oi WHERE oi.order_id = o.id ORDER BY oi.sort_order LIMIT 1) AS image_key,
    (SELECT count(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
  FROM community_requests cr JOIN orders o ON o.id = cr.order_id JOIN vendors v ON v.id = o.vendor_id`;

/** The public page of a request: anyone with it can see the meal and pay for it (no account needed). */
const communityShareUrl = (id: string) => `${env.frontendUrl}/community/${id}`;

/** Public card. Only the display name the requester chose is shown: never their real name, phone or delivery address. */
function feedDto(r: FeedRow, admin = false) {
  const reserved = !!r.reserved_until && new Date(r.reserved_until) > new Date();
  return {
    id: r.id, shareUrl: communityShareUrl(r.id), displayName: r.display_name, story: r.story, status: r.status, mealSummary: r.meal_summary, imageUrl: resolveImageUrl(r.image_key), itemCount: r.item_count,
    vendor: { name: r.vendor_name, area: r.vendor_area, town: r.vendor_town }, fulfilment: r.fulfilment,
    targetGhs: pesewasToGhs(r.target_pesewas), fundedGhs: pesewasToGhs(r.funded_pesewas), remainingGhs: pesewasToGhs(r.target_pesewas - r.funded_pesewas),
    fundingModel: r.funding_model, someoneIsPaying: reserved, expiresAt: r.expires_at, fundedAt: r.funded_at, createdAt: r.created_at,
    ...(admin ? { orderId: r.order_id, requesterUserId: r.requester_user_id, moderationStatus: r.moderation_status, reportCount: r.report_count, moderationNote: r.moderation_note ?? null } : {}),
  };
}

const closed = (msg = "This request is no longer open.") => appError(ErrorCodes.COMMUNITY_REQUEST_CLOSED, msg, 409, "community_request_closed");

/**
 * Community meal requests: a customer may publish an order publicly; anyone can fund it. First release: ONE payer covers the whole
 * meal (funding_model SINGLE). Partial funding is prepared in the schema (funded_pesewas, contributions) but not switched on.
 *
 * Double funding is prevented twice: (1) while one person is on the payment page the request is reserved for a few minutes, and
 * (2) if two payments still succeed, the second one is refunded automatically (unique PAID payment per order).
 */
export const CommunityService = {
  async assertCanPost(m: EntityManager, actor: Actor) {
    if (!(await PlatformSettingService.value("community.enabled", m))) throw appError(ErrorCodes.COMMUNITY_NOT_ELIGIBLE, "Community requests are switched off at the moment.", 403, "community_disabled");
    const u = rowsOf<{ created_at: Date; phone_verified_at: Date | null }>(await m.query(`SELECT created_at, phone_verified_at FROM users WHERE id = $1`, [actor.userId]))[0];
    if (!u.phone_verified_at) throw appError(ErrorCodes.COMMUNITY_NOT_ELIGIBLE, "Confirm your phone number before posting a community request.", 403, "community_not_eligible");
    const minHours = await PlatformSettingService.value("community.min_account_age_hours", m);
    if (Date.now() - new Date(u.created_at).getTime() < minHours * 3600_000) {
      throw appError(ErrorCodes.COMMUNITY_NOT_ELIGIBLE, `New accounts can post community requests after ${minHours} hours. You can still use Pay for Me with friends.`, 403, "community_not_eligible");
    }
    const max = await PlatformSettingService.value("community.max_open_per_user", m);
    // Past their end time they no longer count, even if the expiry job has not closed them yet.
    const open = rowsOf<{ id: string; order_id: string }>(await m.query(
      `SELECT id, order_id FROM community_requests WHERE requester_user_id = $1 AND status = 'OPEN' AND expires_at > now() ORDER BY created_at DESC`, [actor.userId]));
    if (open.length >= max) {
      throw appError(ErrorCodes.COMMUNITY_LIMIT_REACHED,
        `You already have ${max === 1 ? "an open community request" : `${max} open community requests`}. You can edit ${max === 1 ? "it" : "one"}, remove ${max === 1 ? "it" : "one"}, or wait until ${max === 1 ? "it is" : "one is"} paid for or ends.`,
        409, "community_limit_reached", open.map((r) => ({ field: "openRequest", message: `${r.id}:${r.order_id}` })));
    }
  },

  async createFor(m: EntityManager, actor: Actor, orderId: string, total: number, expiresAt: Date, input: { displayName?: string | null; story?: string | null }) {
    const fallback = rowsOf<{ community_display_name: string | null }>(await m.query(`SELECT community_display_name FROM users WHERE id = $1`, [actor.userId]))[0]?.community_display_name;
    const displayName = input.displayName || fallback || actor.firstName;
    const r = rowsOf<{ id: string }>(await m.query(
      `INSERT INTO community_requests (order_id, requester_user_id, display_name, story, target_pesewas, expires_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [orderId, actor.userId, displayName, input.story ?? null, total, expiresAt]))[0];
    return { id: r.id, shareUrl: communityShareUrl(r.id), displayName, expiresAt, status: "OPEN" };
  },

  async forOrder(orderId: string) {
    const db = await getDataSource();
    const r = rowsOf<FeedRow>(await db.query(`${FEED_SELECT} WHERE cr.order_id = $1`, [orderId]))[0];
    return r ? { ...feedDto(r), moderationStatus: r.moderation_status } : null;
  },

  async feed(q: { page: number; limit: number; skip: number }) {
    const db = await getDataSource();
    if (!(await PlatformSettingService.value("community.enabled"))) return { items: [], meta: buildPaginationMeta(0, q.page, q.limit) };
    const w = `cr.status = 'OPEN' AND cr.moderation_status = 'VISIBLE' AND cr.expires_at > now()`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM community_requests cr WHERE ${w}`))[0].n;
    const rows = rowsOf<FeedRow>(await db.query(`${FEED_SELECT} WHERE ${w} ORDER BY cr.created_at DESC LIMIT $1 OFFSET $2`, [q.limit, q.skip]));
    return { items: rows.map((r) => feedDto(r)), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async detail(id: string) {
    const db = await getDataSource();
    const r = rowsOf<FeedRow>(await db.query(`${FEED_SELECT} WHERE cr.id = $1 AND cr.moderation_status = 'VISIBLE'`, [id]))[0];
    if (!r) throw Errors.notFound("Community request");
    // The person who funds it is charged the service fee on top of the meal when the customer-pays-the-Paystack-fee setting is on.
    const fee = await orderFeeSummary(db, { id: r.order_id, total_pesewas: r.target_pesewas, status: r.status === "OPEN" ? "AWAITING_PAYMENT" : r.status });
    return { ...feedDto(r), ...fee };
  },

  /** A guest or a signed-in person pays for the whole meal. Contact details are kept only with explicit consent (for a thank-you). */
  async contribute(id: string, input: { displayName: string | null; anonymous: boolean; email: string | null; phone: string | null; consent: boolean; message: string | null; ip: string | null }, actor: Actor | null) {
    const db = await getDataSource();
    const r = rowsOf<CommunityRow>(await db.query(`SELECT * FROM community_requests WHERE id = $1`, [id]))[0];
    if (!r || r.moderation_status !== "VISIBLE") throw Errors.notFound("Community request");
    if (r.status !== "OPEN" || new Date(r.expires_at) <= new Date()) throw closed(r.status === "FUNDED" ? "Someone has already covered this meal. Thank you!" : undefined);
    if (actor?.userId === r.requester_user_id) throw Errors.invalidState("You cannot fund your own request");
    const minutes = await PlatformSettingService.value("community.reservation_minutes");
    // One visitor (account or IP) may hold only ONE community request at a time while on the payment page; otherwise a single person
    // could keep the whole feed "being paid for" without paying.
    const ip = input.ip && input.ip !== "unknown" ? input.ip : null;
    if (actor?.userId || ip) {
      const other = rowsOf<{ id: string }>(await db.query(
        `SELECT cr.id FROM community_requests cr JOIN payments p ON p.id = cr.reserved_payment_id
          WHERE cr.reserved_until > now() AND p.status = 'PENDING' AND cr.id <> $1
            AND (($2::uuid IS NOT NULL AND p.payer_user_id = $2::uuid) OR ($3::varchar IS NOT NULL AND p.payer_ip = $3::varchar)) LIMIT 1`,
        [r.id, actor?.userId ?? null, ip]))[0];
      if (other) {
        throw appError(ErrorCodes.COMMUNITY_REQUEST_RESERVED, "You already have a payment open for another meal. Finish or close it first, or try again in a few minutes.",
          429, "community_payment_open_elsewhere");
      }
    }
    return PaymentService.start(r.order_id, {
      kind: "COMMUNITY", userId: actor?.userId ?? null, name: input.anonymous ? null : (input.displayName ?? (actor ? actor.firstName : null)),
      email: input.email ?? actor?.email ?? null, phone: input.phone ?? actor?.phone ?? null, ip,
    }, {
      communityRequestId: r.id,
      inTx: async (m, paymentId) => {
        // The order row is already locked by PaymentService.start; the request row is locked second (same order everywhere).
        const cur = rowsOf<CommunityRow & { reserved_payment_id: string | null; reserved_status: string | null }>(await m.query(
          `SELECT cr.*, p.status AS reserved_status FROM community_requests cr LEFT JOIN payments p ON p.id = cr.reserved_payment_id WHERE cr.id = $1 FOR UPDATE OF cr`, [r.id]))[0];
        if (cur.status !== "OPEN" || cur.moderation_status !== "VISIBLE") throw closed();
        if (cur.reserved_until && new Date(cur.reserved_until) > new Date() && cur.reserved_status === "PENDING") {
          throw appError(ErrorCodes.COMMUNITY_REQUEST_RESERVED, "Someone is paying for this meal right now. Check again in a few minutes.", 409, "community_request_reserved");
        }
        await m.query(`UPDATE community_requests SET reserved_until = now() + make_interval(mins => $2), reserved_payment_id = $3 WHERE id = $1`, [r.id, minutes, paymentId]);
        await m.query(
          `INSERT INTO contributions (community_request_id, payment_id, user_id, display_name, is_anonymous, amount_pesewas, contact_phone, contact_email, contact_consent, message)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [r.id, paymentId, actor?.userId ?? null, input.anonymous ? null : input.displayName, input.anonymous, cur.target_pesewas - cur.funded_pesewas,
           input.consent ? input.phone : null, input.consent ? input.email : null, input.consent, input.message]);
      },
    });
  },

  async report(actor: Actor, id: string, reason: "SPAM" | "FRAUD" | "OFFENSIVE" | "OTHER", details: string | null) {
    const db = await getDataSource();
    const hidden = await db.transaction(async (m) => {
      const r = rowsOf<CommunityRow>(await m.query(`SELECT * FROM community_requests WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!r || r.moderation_status === "REMOVED") throw Errors.notFound("Community request");
      if (r.requester_user_id === actor.userId) throw Errors.invalidState("You cannot report your own request");
      const ins = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO community_reports (community_request_id, reporter_user_id, reason, details) VALUES ($1,$2,$3,$4) ON CONFLICT (community_request_id, reporter_user_id) DO NOTHING RETURNING id`,
        [id, actor.userId, reason, details]));
      if (!ins.length) return false;
      const n = rowsOf<{ report_count: number }>(await m.query(`UPDATE community_requests SET report_count = report_count + 1 WHERE id = $1 RETURNING report_count`, [id]))[0].report_count;
      const threshold = await PlatformSettingService.value("community.report_hide_threshold", m);
      if (r.moderation_status === "VISIBLE" && n >= threshold) {
        await m.query(`UPDATE community_requests SET moderation_status = 'HIDDEN_BY_REPORTS' WHERE id = $1`, [id]);
        await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.COMMUNITY_MODERATE]), title: "Community request hidden by reports",
          body: `A request by "${r.display_name}" was reported ${n} times and is hidden until reviewed.`, url: `/admin/community/${id}`, dedupeKey: `community-hidden:${id}` });
        await notify(m, { type: NotificationType.COMMUNITY_HIDDEN, userIds: [r.requester_user_id], title: "Your request is being reviewed",
          body: "Your community request was reported and is hidden while ChooLink checks it.", url: `/orders/${r.order_id}`, dedupeKey: `community-hidden-req:${id}` });
        return true;
      }
      return false;
    });
    dispatchAfterCommit();
    return { reported: true, hidden };
  },

  /* ───────── Thank-you ───────── */

  /**
   * Optional thank-you from the person who received the meal. Delivered in the app when the payer has an account, by SMS when a guest
   * contributor gave a phone number AND consented, otherwise only kept (the app can offer to share it another way). Never blocks anything.
   */
  async sendThankYou(actor: Actor, orderId: string, message: string) {
    const db = await getDataSource();
    const res = await db.transaction(async (m) => {
      const o = rowsOf<{ id: string; code: string; customer_user_id: string; payment_mode: string; vendor_name: string }>(await m.query(
        `SELECT id, code, customer_user_id, payment_mode, vendor_name FROM orders WHERE id = $1`, [orderId]))[0];
      if (!o || o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      if (o.payment_mode === "SELF") throw Errors.invalidState("You paid for this order yourself");
      const p = rowsOf<{ id: string; payer_user_id: string | null }>(await m.query(`SELECT id, payer_user_id FROM payments WHERE order_id = $1 AND status = 'PAID' AND NOT is_duplicate`, [orderId]))[0];
      if (!p) throw Errors.invalidState("This order has not been paid yet");
      const c = rowsOf<{ id: string; user_id: string | null; contact_phone: string | null; contact_consent: boolean }>(await m.query(`SELECT id, user_id, contact_phone, contact_consent FROM contributions WHERE payment_id = $1`, [p.id]))[0];
      const exists = rowsOf(await m.query(`SELECT 1 FROM thank_you_messages WHERE order_id = $1 AND from_user_id = $2`, [orderId, actor.userId]));
      if (exists.length) throw Errors.exists("Thank-you", "You already said thank you for this meal");
      const toUser = c ? c.user_id : p.payer_user_id;
      const smsTo = !toUser && c?.contact_consent ? c.contact_phone : null;
      const channel = toUser ? "IN_APP" : smsTo ? "SMS" : "NONE";
      const sender = rowsOf<{ community_display_name: string | null }>(await m.query(`SELECT community_display_name FROM users WHERE id = $1`, [actor.userId]))[0]?.community_display_name ?? actor.firstName;
      const t = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO thank_you_messages (order_id, contribution_id, from_user_id, to_user_id, message, delivery_channel, delivered_at) VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $6::varchar = 'NONE' THEN NULL ELSE now() END) RETURNING id`,
        [orderId, c?.id ?? null, actor.userId, toUser, message, channel]))[0];
      const meals = await mealSummary(m, orderId);
      if (toUser) {
        // data drives the special "thank-you card" in the app (sender, quote, what was eaten, where from).
        await notify(m, { type: NotificationType.THANK_YOU_RECEIVED, userIds: [toUser], title: `💛 ${sender} says thank you`,
          body: `"${message}" — for ${meals} from ${o.vendor_name}`, url: `/thank-yous?highlight=${t.id}`, dedupeKey: `thanks:${t.id}`,
          data: { kind: "THANK_YOU", thankYouId: t.id, senderName: sender, message, meals, vendorName: o.vendor_name, orderCode: o.code } });
      } else if (smsTo) {
        await notify(m, { type: NotificationType.THANK_YOU_RECEIVED, userIds: [], title: "", body: "", url: "/", dedupeKey: `thanks-sms:${t.id}`,
          sms: { to: [smsTo], orderId, body: `ChooLink 💛 ${sender} says thank you for the ${meals.slice(0, 40)}: "${message.slice(0, 160)}"` } });
      }
      const recipient = toUser ? rowsOf<{ first_name: string; email: string | null }>(await m.query(`SELECT first_name, email FROM users WHERE id = $1`, [toUser]))[0] : null;
      return { id: t.id, deliveryChannel: channel, delivered: channel !== "NONE",
        email: recipient?.email ? { to: recipient.email, recipientName: recipient.first_name, senderName: sender, message, vendorName: o.vendor_name, meals, orderCode: o.code } : null };
    });
    dispatchAfterCommit();
    // A keepsake by e-mail too (after commit; never blocks or fails the thank-you).
    if (res.email) {
      const e = res.email;
      void EmailService.sendThankYou(e.to, { recipientName: e.recipientName, senderName: e.senderName, message: e.message, vendorName: e.vendorName, meals: e.meals,
        orderCode: e.orderCode, url: `${env.frontendUrl}/thank-yous?highlight=${res.id}` });
    }
    return { id: res.id, deliveryChannel: res.deliveryChannel, delivered: res.delivered };
  },

  async thankYousReceived(actor: Actor) {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT t.id, t.message, t.created_at, COALESCE(u.community_display_name, u.first_name) AS from_name, o.code AS order_code, o.vendor_name,
              (SELECT string_agg(CASE WHEN i.quantity > 1 THEN i.quantity || ' × ' || i.meal_name ELSE i.meal_name END, ', ' ORDER BY i.sort_order)
                 FROM order_items i WHERE i.order_id = o.id) AS meals
         FROM thank_you_messages t JOIN users u ON u.id = t.from_user_id JOIN orders o ON o.id = t.order_id
        WHERE t.to_user_id = $1 ORDER BY t.created_at DESC LIMIT 100`, [actor.userId])) as
      { id: string; message: string; created_at: Date; from_name: string; order_code: string; vendor_name: string; meals: string | null }[];
    return rows.map((r) => ({ id: r.id, fromName: r.from_name, message: r.message, createdAt: r.created_at, orderCode: r.order_code, vendorName: r.vendor_name, meals: r.meals }));
  },

  /* ───────── Administrator moderation ───────── */

  async adminList(q: { page: number; limit: number; skip: number; status?: string; moderation?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { args.push(q.status); where.push(`cr.status = $${args.length}`); }
    if (q.moderation) { args.push(q.moderation); where.push(`cr.moderation_status = $${args.length}`); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM community_requests cr ${w}`, args))[0].n;
    const rows = rowsOf<FeedRow>(await db.query(`${FEED_SELECT} ${w} ORDER BY (cr.moderation_status = 'HIDDEN_BY_REPORTS') DESC, cr.created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    return { items: rows.map((r) => feedDto(r, true)), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async adminDetail(id: string) {
    const db = await getDataSource();
    const r = rowsOf<FeedRow>(await db.query(`${FEED_SELECT} WHERE cr.id = $1`, [id]))[0];
    if (!r) throw Errors.notFound("Community request");
    const reports = (await db.query(
      `SELECT rp.id, rp.reason, rp.details, rp.status, rp.created_at AS "createdAt", u.first_name || ' ' || u.last_name AS reporter FROM community_reports rp JOIN users u ON u.id = rp.reporter_user_id
        WHERE rp.community_request_id = $1 ORDER BY rp.created_at`, [id])) as Record<string, unknown>[];
    const contributions = (await db.query(
      `SELECT c.id, c.display_name AS "displayName", c.is_anonymous AS "isAnonymous", trim(to_char(c.amount_pesewas / 100.0, 'FM999999990.00')) AS "amountGhs", c.status,
              c.paid_at AS "paidAt", c.user_id AS "userId", p.reference FROM contributions c JOIN payments p ON p.id = c.payment_id
        WHERE c.community_request_id = $1 ORDER BY c.created_at`, [id])) as Record<string, unknown>[];
    return { ...feedDto(r, true), reports, contributions };
  },

  /** hide: out of the feed (reversible). restore: back in the feed. remove: permanently out; an unpaid order is cancelled. */
  async moderate(actor: Actor, id: string, action: "hide" | "restore" | "remove", note: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const r = rowsOf<CommunityRow>(await m.query(`SELECT * FROM community_requests WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!r) throw Errors.notFound("Community request");
      const status = action === "restore" ? "VISIBLE" : action === "hide" ? "HIDDEN_BY_REPORTS" : "REMOVED";
      await m.query(`UPDATE community_requests SET moderation_status = $2, moderation_note = $3, moderated_by_user_id = $4, moderated_at = now() WHERE id = $1`, [id, status, note, actor.userId]);
      await m.query(`UPDATE community_reports SET status = $2, handled_by_user_id = $3, handled_at = now() WHERE community_request_id = $1 AND status = 'OPEN'`,
        [id, action === "restore" ? "DISMISSED" : "ACTIONED", actor.userId]);
      if (action === "remove" && r.status === "OPEN") {
        await m.query(`UPDATE community_requests SET status = 'CLOSED', closed_at = now() WHERE id = $1`, [id]);
        // Only an unpaid order is cancelled (a payment arriving later is refunded automatically), and only then is it recorded as cancelled.
        const cancelled = rowsOf<{ id: string }>(await m.query(
          `UPDATE orders SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = 'ADMIN', cancellation_reason = 'Community request removed by ChooLink', row_version = row_version + 1
            WHERE id = $1 AND status = 'AWAITING_PAYMENT' RETURNING id`, [r.order_id]));
        if (cancelled.length) {
          await m.query(`INSERT INTO order_events (order_id, event, actor, actor_user_id, note) VALUES ($1,'CANCELLED','ADMIN',$2,'Community request removed')`, [r.order_id, actor.userId]);
        }
      }
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.COMMUNITY, action: action === "restore" ? AuditAction.COMMUNITY_RESTORED : action === "hide" ? AuditAction.COMMUNITY_HIDDEN : AuditAction.COMMUNITY_REMOVED,
        entityType: "community_requests", entityId: id, summary: note, meta }, m);
      if (action !== "restore") {
        await notify(m, { type: NotificationType.COMMUNITY_HIDDEN, userIds: [r.requester_user_id], title: action === "remove" ? "Your community request was removed" : "Your community request is hidden",
          body: note, url: `/orders/${r.order_id}`, dedupeKey: `community-mod:${id}:${action}:${Date.now()}` });
      }
    });
    dispatchAfterCommit();
    return this.adminDetail(id);
  },

  async openReports(q: { page: number; limit: number; skip: number }) {
    const db = await getDataSource();
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM community_reports WHERE status = 'OPEN'`))[0].n;
    const rows = (await db.query(
      `SELECT rp.id, rp.community_request_id AS "communityRequestId", rp.reason, rp.details, rp.created_at AS "createdAt", cr.display_name AS "displayName",
              cr.report_count AS "reportCount", cr.moderation_status AS "moderationStatus"
         FROM community_reports rp JOIN community_requests cr ON cr.id = rp.community_request_id WHERE rp.status = 'OPEN' ORDER BY rp.created_at DESC LIMIT $1 OFFSET $2`, [q.limit, q.skip])) as Record<string, unknown>[];
    return { items: rows, meta: buildPaginationMeta(total, q.page, q.limit) };
  },
};

/** "2 × Jollof with chicken, Sobolo" (short, for messages). */
async function mealSummary(m: EntityManager, orderId: string): Promise<string> {
  const r = rowsOf<{ s: string | null }>(await m.query(
    `SELECT string_agg(CASE WHEN quantity > 1 THEN quantity || ' × ' || meal_name ELSE meal_name END, ', ' ORDER BY sort_order) AS s FROM order_items WHERE order_id = $1`, [orderId]))[0];
  const text = r?.s ?? "meal";
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}
