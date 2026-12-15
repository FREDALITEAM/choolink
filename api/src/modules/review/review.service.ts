import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { rowsOf } from "@/lib/money/money";
import { dispatchAfterCommit, notify, vendorMemberIds } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { ratingDto, refreshRatingPolicy } from "./rating";

/**
 * Reviews. One per COMPLETED order, written by the customer who placed it, within `reviews.window_days` of completion and never by
 * a member of the store itself. The customer may change it for `reviews.edit_hours` and only until the store replies. The store's
 * owner may write one public reply. An administrator may hide a review (it stays on record, who hid it and why, and leaves the numbers).
 * vendors.rating_count / rating_sum are recomputed from the table under a lock on the vendor row, in the same transaction as every change.
 */
interface ReviewRow {
  id: string; order_id: string; vendor_id: string; customer_user_id: string | null; reviewer_name: string; rating: number; comment: string | null; status: "VISIBLE" | "HIDDEN";
  vendor_reply: string | null; vendor_replied_at: Date | null; hidden_reason: string | null; hidden_at: Date | null; edited_at: Date | null; created_at: Date;
}
type Page = { page: number; limit: number; skip: number };

const publicDto = (r: ReviewRow) => ({
  id: r.id, rating: r.rating, comment: r.comment, reviewerName: r.reviewer_name, createdAt: r.created_at, edited: !!r.edited_at,
  reply: r.vendor_reply ? { text: r.vendor_reply, repliedAt: r.vendor_replied_at } : null,
});

async function recompute(m: EntityManager, vendorId: string) {
  await m.query(`SELECT 1 FROM vendors WHERE id = $1 FOR UPDATE`, [vendorId]); // serialises concurrent reviews of one store
  await m.query(
    `UPDATE vendors SET rating_count = (SELECT count(*)::int FROM reviews WHERE vendor_id = $1 AND status = 'VISIBLE'),
                        rating_sum = (SELECT COALESCE(sum(rating), 0)::int FROM reviews WHERE vendor_id = $1 AND status = 'VISIBLE') WHERE id = $1`, [vendorId]);
}

async function enabled(m?: EntityManager) { return (await PlatformSettingService.value("reviews.enabled", m)) === true; }

async function distribution(db: { query: EntityManager["query"] }, vendorId: string) {
  const rows = rowsOf<{ rating: number; n: number }>(await db.query(`SELECT rating, count(*)::int AS n FROM reviews WHERE vendor_id = $1 AND status = 'VISIBLE' GROUP BY rating`, [vendorId]));
  const d: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const r of rows) d[String(r.rating)] = r.n;
  return d;
}

export const ReviewService = {
  /** Customer: create the review of a completed order, or change it while allowed. */
  async save(actor: Actor, orderId: string, input: { rating: number; comment: string | null }, meta: RequestMeta) {
    const db = await getDataSource();
    let result!: ReturnType<typeof publicDto> & { canEdit: boolean };
    await db.transaction(async (m) => {
      if (!(await enabled(m))) throw Errors.invalidState("Reviews are switched off at the moment");
      const o = rowsOf<{ id: string; code: string; vendor_id: string; customer_user_id: string; status: string; completed_at: Date | null }>(await m.query(
        `SELECT id, code, vendor_id, customer_user_id, status, completed_at FROM orders WHERE id = $1 FOR UPDATE`, [orderId]))[0];
      if (!o || o.customer_user_id !== actor.userId) throw Errors.notFound("Order"); // never reveal someone else's order
      if (o.status !== "COMPLETED") throw Errors.invalidState("You can review an order once it is completed");
      const windowDays = Number(await PlatformSettingService.value("reviews.window_days", m));
      if (o.completed_at && Date.now() - new Date(o.completed_at).getTime() > windowDays * 86_400_000) throw Errors.invalidState(`Reviews are open for ${windowDays} days after an order is completed`);
      const member = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM vendor_members WHERE vendor_id = $1 AND user_id = $2`, [o.vendor_id, actor.userId]))[0].n;
      if (member > 0) throw Errors.invalidState("You cannot review your own store");

      // Lock order everywhere: order -> vendor -> review. (Taking the vendor lock only at the end, after the insert has already
      // share-locked the vendor row through the foreign key, deadlocked two parallel reviews of one store.)
      await m.query(`SELECT 1 FROM vendors WHERE id = $1 FOR UPDATE`, [o.vendor_id]);
      const existing = rowsOf<ReviewRow>(await m.query(`SELECT * FROM reviews WHERE order_id = $1 FOR UPDATE`, [orderId]))[0];
      let row: ReviewRow;
      if (!existing) {
        const u = rowsOf<{ first_name: string; last_name: string }>(await m.query(`SELECT first_name, last_name FROM users WHERE id = $1`, [actor.userId]))[0];
        const name = `${(u?.first_name ?? "").trim()} ${(u?.last_name ?? "").trim().charAt(0)}`.trim().replace(/\s+/g, " ");
        const reviewerName = (name ? (u?.last_name ? `${name}.` : name) : "A customer").slice(0, 60);
        row = rowsOf<ReviewRow>(await m.query(
          `INSERT INTO reviews (order_id, vendor_id, customer_user_id, reviewer_name, rating, comment) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [orderId, o.vendor_id, actor.userId, reviewerName, input.rating, input.comment]))[0];
        await recompute(m, o.vendor_id);
        await notify(m, { type: NotificationType.VENDOR_NEW_REVIEW, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id,
          title: `New ${input.rating}-star review`, body: `${row.reviewer_name} rated order ${o.code} ${input.rating} out of 5${input.comment ? `: "${input.comment.slice(0, 120)}"` : "."}`,
          url: "/vendor/reviews", dedupeKey: `review-new:${row.id}`, push: { urgency: "low" } });
        await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.REVIEW_CREATED, entityType: "reviews", entityId: row.id, summary: `${input.rating} stars for order ${o.code}`, meta }, m);
      } else {
        if (existing.status === "HIDDEN") throw Errors.invalidState("This review was hidden by ChooLink and can no longer be changed");
        if (existing.vendor_reply) throw Errors.invalidState("The store has replied to this review, so it can no longer be changed");
        const editHours = Number(await PlatformSettingService.value("reviews.edit_hours", m));
        if (Date.now() - new Date(existing.created_at).getTime() > editHours * 3_600_000) throw Errors.invalidState(editHours === 0 ? "Reviews cannot be changed once posted" : `A review can be changed for ${editHours} hours after posting`);
        row = rowsOf<ReviewRow>(await m.query(`UPDATE reviews SET rating = $2, comment = $3, edited_at = now() WHERE id = $1 RETURNING *`, [existing.id, input.rating, input.comment]))[0];
        await recompute(m, o.vendor_id);
        await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.REVIEW_EDITED, entityType: "reviews", entityId: row.id, summary: `Changed to ${input.rating} stars for order ${o.code}`, meta }, m);
      }
      result = { ...publicDto(row), canEdit: await this.canEdit(m, row) };
    });
    dispatchAfterCommit();
    return result;
  },

  async canEdit(m: EntityManager | undefined, r: ReviewRow) {
    if (r.status !== "VISIBLE" || r.vendor_reply) return false;
    const editHours = Number(await PlatformSettingService.value("reviews.edit_hours", m));
    return editHours > 0 && Date.now() - new Date(r.created_at).getTime() <= editHours * 3_600_000;
  },

  /** For the customer's order page: may they review, and what did they write. */
  async forOrder(order: { id: string; status: string; completed_at: Date | null; vendor_id: string }, userId: string) {
    const db = await getDataSource();
    const on = await enabled();
    const r = rowsOf<ReviewRow>(await db.query(`SELECT * FROM reviews WHERE order_id = $1`, [order.id]))[0];
    let canReview = false;
    if (on && order.status === "COMPLETED" && !r) {
      const windowDays = Number(await PlatformSettingService.value("reviews.window_days"));
      const member = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM vendor_members WHERE vendor_id = $1 AND user_id = $2`, [order.vendor_id, userId]))[0].n;
      canReview = member === 0 && (!order.completed_at || Date.now() - new Date(order.completed_at).getTime() <= windowDays * 86_400_000);
    }
    return { enabled: on, canReview, canEdit: on && r ? await this.canEdit(undefined, r) : false, review: r ? { ...publicDto(r), hidden: r.status === "HIDDEN" } : null };
  },

  /** Public: a store's reviews (newest first) and the summary. Empty while reviews are switched off. */
  async publicForVendor(slug: string, p: Page) {
    const db = await getDataSource();
    const v = rowsOf<{ id: string; name: string; rating_count: number; rating_sum: number }>(await db.query(
      `SELECT id, name, rating_count, rating_sum FROM vendors WHERE slug = $1 AND status = 'VERIFIED'`, [slug]))[0];
    if (!v) throw Errors.notFound("Vendor");
    await refreshRatingPolicy();
    if (!(await enabled())) return { items: [], meta: buildPaginationMeta(0, p.page, p.limit), summary: { enabled: false, rating: null, count: 0, distribution: null } };
    const rows = rowsOf<ReviewRow>(await db.query(`SELECT * FROM reviews WHERE vendor_id = $1 AND status = 'VISIBLE' ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [v.id, p.limit, p.skip]));
    return { items: rows.map(publicDto), meta: buildPaginationMeta(v.rating_count, p.page, p.limit),
      summary: { enabled: true, rating: ratingDto(v.rating_count, v.rating_sum), count: v.rating_count, distribution: await distribution(db, v.id) } };
  },

  /** The store's own view: every visible review, the true average (no minimum), and which ones still wait for a reply. */
  async forVendor(vendorId: string, p: Page, opts: { unanswered?: boolean } = {}) {
    const db = await getDataSource();
    const v = rowsOf<{ rating_count: number; rating_sum: number }>(await db.query(`SELECT rating_count, rating_sum FROM vendors WHERE id = $1`, [vendorId]))[0];
    if (!v) throw Errors.notFound("Vendor");
    const where = `vendor_id = $1 AND status = 'VISIBLE'${opts.unanswered ? ` AND vendor_reply IS NULL` : ""}`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM reviews WHERE ${where}`, [vendorId]))[0].n;
    const rows = rowsOf<ReviewRow & { code: string }>(await db.query(
      `SELECT r.*, o.code FROM reviews r JOIN orders o ON o.id = r.order_id WHERE ${where.replace(/\b(vendor_id|status|vendor_reply)\b/g, "r.$1")} ORDER BY r.created_at DESC, r.id LIMIT $2 OFFSET $3`, [vendorId, p.limit, p.skip]));
    const on = await enabled();
    const replies = (await PlatformSettingService.value("reviews.vendor_replies")) === true;
    return { items: rows.map((r) => ({ ...publicDto(r), orderCode: r.code, canReply: on && replies && !r.vendor_reply })), meta: buildPaginationMeta(total, p.page, p.limit),
      summary: { enabled: on, repliesEnabled: replies, count: v.rating_count, average: v.rating_count ? Math.round((v.rating_sum / v.rating_count) * 10) / 10 : null, distribution: await distribution(db, vendorId) } };
  },

  /** Store owner: one public reply per review. */
  async reply(actor: Actor & { vendor?: { vendorId: string } }, vendorId: string, reviewId: string, text: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      if (!(await enabled(m))) throw Errors.invalidState("Reviews are switched off at the moment");
      if ((await PlatformSettingService.value("reviews.vendor_replies", m)) !== true) throw Errors.invalidState("Replies to reviews are switched off at the moment");
      const r = rowsOf<ReviewRow>(await m.query(`SELECT * FROM reviews WHERE id = $1 AND vendor_id = $2 FOR UPDATE`, [reviewId, vendorId]))[0];
      if (!r) throw Errors.notFound("Review");
      if (r.status !== "VISIBLE") throw Errors.invalidState("This review is hidden");
      if (r.vendor_reply) throw Errors.invalidState("You have already replied to this review");
      await m.query(`UPDATE reviews SET vendor_reply = $2, vendor_replied_at = now(), vendor_reply_by_user_id = $3 WHERE id = $1`, [reviewId, text, actor.userId]);
      if (r.customer_user_id) await notify(m, { type: NotificationType.REVIEW_REPLY, userIds: [r.customer_user_id], title: "The store replied to your review", body: text.slice(0, 160), url: `/orders/${r.order_id}`,
        dedupeKey: `review-reply:${r.id}`, push: { urgency: "low" } });
      await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.ORDER, action: AuditAction.REVIEW_REPLIED, entityType: "reviews", entityId: reviewId, summary: "Store replied to a review", meta }, m);
    });
    dispatchAfterCommit();
    return this.forVendor(vendorId, { page: 1, limit: 20, skip: 0 });
  },

  // ── administrators ──
  async adminList(q: Page & { status?: "VISIBLE" | "HIDDEN"; vendorId?: string; maxRating?: number; search?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = []; const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (q.status) where.push(`r.status = ${add(q.status)}`);
    if (q.vendorId) where.push(`r.vendor_id = ${add(q.vendorId)}`);
    if (q.maxRating) where.push(`r.rating <= ${add(q.maxRating)}`);
    if (q.search) { const p = add(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(r.comment ILIKE ${p} OR o.code ILIKE ${p} OR v.name ILIKE ${p})`); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM reviews r JOIN orders o ON o.id = r.order_id JOIN vendors v ON v.id = r.vendor_id ${w}`, args))[0].n;
    const rows = rowsOf<ReviewRow & { code: string; vendor_name: string; vendor_slug: string }>(await db.query(
      `SELECT r.*, o.code, v.name AS vendor_name, v.slug AS vendor_slug FROM reviews r JOIN orders o ON o.id = r.order_id JOIN vendors v ON v.id = r.vendor_id ${w}
        ORDER BY r.created_at DESC, r.id LIMIT ${add(q.limit)} OFFSET ${add(q.skip)}`, args));
    return { items: rows.map((r) => ({ ...publicDto(r), status: r.status, orderCode: r.code, orderId: r.order_id, vendor: { id: r.vendor_id, name: r.vendor_name, slug: r.vendor_slug },
      hiddenReason: r.hidden_reason, hiddenAt: r.hidden_at })), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async setHidden(actor: Actor, reviewId: string, hide: boolean, reason: string | null, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const v0 = rowsOf<{ vendor_id: string }>(await m.query(`SELECT vendor_id FROM reviews WHERE id = $1`, [reviewId]))[0];
      if (!v0) throw Errors.notFound("Review");
      await m.query(`SELECT 1 FROM vendors WHERE id = $1 FOR UPDATE`, [v0.vendor_id]); // same lock order as save(): vendor before review
      const r = rowsOf<ReviewRow>(await m.query(`SELECT * FROM reviews WHERE id = $1 FOR UPDATE`, [reviewId]))[0];
      if (!r) throw Errors.notFound("Review");
      if (hide ? r.status === "HIDDEN" : r.status === "VISIBLE") return; // already as asked
      await m.query(hide
        ? `UPDATE reviews SET status = 'HIDDEN', hidden_reason = $2, hidden_by_user_id = $3, hidden_at = now() WHERE id = $1`
        : `UPDATE reviews SET status = 'VISIBLE', hidden_reason = NULL, hidden_by_user_id = NULL, hidden_at = NULL WHERE id = $1`, hide ? [reviewId, reason, actor.userId] : [reviewId]);
      await recompute(m, r.vendor_id);
      if (hide && r.customer_user_id) await notify(m, { type: NotificationType.REVIEW_HIDDEN, userIds: [r.customer_user_id], title: "Your review was hidden",
        body: "It was hidden because it did not follow ChooLink's review rules. Contact support if you think this is a mistake.", url: `/orders/${r.order_id}`, dedupeKey: `review-hidden:${r.id}:${Date.now()}`, push: false });
      await writeAuditLog({ actorUserId: actor.userId, vendorId: r.vendor_id, category: AuditCategory.ORDER, action: hide ? AuditAction.REVIEW_HIDDEN : AuditAction.REVIEW_UNHIDDEN,
        entityType: "reviews", entityId: reviewId, summary: hide ? `Review hidden: ${reason}` : "Review made visible again", meta }, m);
    });
    dispatchAfterCommit();
    return { id: reviewId, status: hide ? "HIDDEN" : "VISIBLE" };
  },
};
