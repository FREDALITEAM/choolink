import { randomInt } from "node:crypto";
import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { formatGhs, pesewasToGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { adminIdsWith, dispatchAfterCommit, notify, vendorMemberIds } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { loadOrder, type OrderRow } from "@/modules/order/order.shared";
import { RefundService } from "@/modules/payment/refund.service";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Support cases. A customer reports a problem with their paid order; the store answers (and may say it accepts the claim); an administrator
 * decides: refund in full, refund part, or no refund. A refund goes through the normal refund flow (approval setting, Paystack, ledger, vendor
 * debt rules), so nothing about money is new here. Who bears Paystack's fee follows "whoever caused it pays": `fault: VENDOR` is recorded as a
 * vendor-initiated refund, `fault: PLATFORM` as ChooLink's own.
 */
export const CASE_KINDS = ["WRONG_ITEM", "MISSING_ITEM", "QUALITY", "LATE", "NOT_DELIVERED", "OVERCHARGED", "OTHER"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
const KIND_LABEL: Record<CaseKind, string> = { WRONG_ITEM: "Wrong item", MISSING_ITEM: "Missing item", QUALITY: "Food quality", LATE: "Late order", NOT_DELIVERED: "Not delivered", OVERCHARGED: "Overcharged", OTHER: "Other problem" };
export const MAX_CASES_PER_ORDER = 3;
const REPORTABLE = ["ACCEPTED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "COMPLETED"];
const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = () => "SC-" + Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");

interface CaseRow {
  id: string; code: string; order_id: string; customer_user_id: string; vendor_id: string; kind: CaseKind; description: string; status: string; vendor_stance: string | null;
  resolution: string | null; resolution_note: string | null; refund_id: string | null; refund_amount_pesewas: number | null; fault: string | null; resolved_at: Date | null; last_activity_at: Date; created_at: Date;
}
interface MsgRow { id: string; author_kind: string; body: string; created_at: Date }
type Audience = "customer" | "vendor" | "admin";

const initial = (f: string, l: string) => `${f} ${l ? l.charAt(0) + "." : ""}`.trim();

/** Can this order be reported now? Shared by the order page ("Report a problem" button) and the create call. */
export async function reportEligibility(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, o: OrderRow & { completed_at?: Date | null }, kind?: CaseKind) {
  const enabled = (await PlatformSettingService.value("support.enabled")) === true;
  const hours = Number(await PlatformSettingService.value("support.report_window_hours"));
  const base = o.completed_at ?? o.paid_at;
  const until = base ? new Date(new Date(base).getTime() + hours * 3_600_000) : null;
  const cases = rowsOf<{ id: string; code: string; status: string }>(await m.query(`SELECT id, code, status FROM support_cases WHERE order_id = $1 ORDER BY created_at DESC`, [o.id]));
  const open = cases.find((c) => c.status !== "RESOLVED") ?? null;
  let reason: string | null = null;
  if (!enabled) reason = "Reporting a problem is switched off right now.";
  else if (o.payment_status === "REFUND_PENDING") reason = "A refund on this order is still being sent. You can report again once it is done.";
  else if (o.payment_status !== "PAID" && o.payment_status !== "PARTIALLY_REFUNDED") reason = "Only a paid order can be reported.";
  else if (!REPORTABLE.includes(o.status)) reason = o.status === "AWAITING_ACCEPTANCE" ? "Wait until the store accepts the order." : "This order can no longer be reported.";
  else if (!until || until.getTime() <= Date.now()) reason = `Problems can be reported for ${hours} hours after the order. That time is over.`;
  else if (open) reason = "You already have an open report for this order.";
  else if (cases.length >= MAX_CASES_PER_ORDER) reason = `An order can have at most ${MAX_CASES_PER_ORDER} reports.`;
  else if (kind === "NOT_DELIVERED" && (o.fulfilment !== "DELIVERY" || !["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "COMPLETED"].includes(o.status))) reason = "Only a delivery that has gone out can be reported as not delivered.";
  else if ((kind === "WRONG_ITEM" || kind === "MISSING_ITEM" || kind === "QUALITY") && o.status !== "COMPLETED") reason = "Report the food itself once the order is completed.";
  return { enabled, canReport: reason === null, reason, reportUntil: until, openCase: open ? { id: open.id, code: open.code, status: open.status } : null };
}

export async function whatsappLink(orderCode?: string | null) {
  const n = (await PlatformSettingService.value("support.whatsapp_number")) as string | null;
  if (!n) return null;
  const text = orderCode ? `Hello ChooLink, I need help with order ${orderCode}.` : "Hello ChooLink, I need help.";
  return { number: n, url: `https://wa.me/${n.replace(/\D/g, "")}?text=${encodeURIComponent(text)}` };
}

async function messages(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, caseId: string, vendorName: string, customerName: string) {
  const rows = rowsOf<MsgRow>(await m.query(`SELECT id, author_kind, body, created_at FROM support_messages WHERE case_id = $1 ORDER BY created_at, id`, [caseId]));
  const who = (k: string) => (k === "CUSTOMER" ? customerName : k === "VENDOR" ? vendorName : "ChooLink support");
  return rows.map((r) => ({ id: r.id, authorKind: r.author_kind, authorName: who(r.author_kind), body: r.body, createdAt: r.created_at }));
}

type Joined = CaseRow & { order_code: string; vendor_name: string; first_name: string; last_name: string; total_pesewas: number; refund_status: string | null; phone?: string | null; payment_status?: string };
const SELECT_CASE = `SELECT c.*, o.code AS order_code, o.total_pesewas, o.payment_status, v.name AS vendor_name, u.first_name, u.last_name, u.phone,
                            (SELECT r.status FROM refunds r WHERE r.id = c.refund_id) AS refund_status
                       FROM support_cases c JOIN orders o ON o.id = c.order_id JOIN vendors v ON v.id = c.vendor_id JOIN users u ON u.id = c.customer_user_id`;

async function dto(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, c: Joined, audience: Audience, withMessages = true) {
  const customerName = audience === "customer" ? "You" : audience === "vendor" ? initial(c.first_name, c.last_name) : `${c.first_name} ${c.last_name}`.trim();
  const base = {
    id: c.id, code: c.code, status: c.status, kind: c.kind, kindLabel: KIND_LABEL[c.kind], description: c.description, createdAt: c.created_at, lastActivityAt: c.last_activity_at,
    order: { id: c.order_id, code: c.order_code, vendorName: c.vendor_name },
    vendorStance: c.vendor_stance, resolution: c.resolution, resolutionNote: c.resolution_note, resolvedAt: c.resolved_at,
    refund: c.refund_id ? { id: c.refund_id, amountGhs: pesewasToGhs(c.refund_amount_pesewas ?? 0), status: c.refund_status } : null,
    ...(withMessages ? { messages: await messages(m, c.id, c.vendor_name, customerName) } : {}),
  };
  if (audience === "customer") return base;
  if (audience === "vendor") return { ...base, customerName, refund: base.refund ? { amountGhs: base.refund.amountGhs } : null };
  return { ...base, customerName, customerPhone: c.phone ?? null, customerUserId: c.customer_user_id, vendorId: c.vendor_id, orderTotalGhs: pesewasToGhs(c.total_pesewas), paymentStatus: c.payment_status ?? null, fault: c.fault };
}

const page = (q: { page: number; limit: number; skip: number }, total: number) => buildPaginationMeta(total, q.page, q.limit);

async function addMessage(m: EntityManager, caseId: string, kind: "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM", userId: string | null, body: string) {
  const r = rowsOf<{ id: string }>(await m.query(`INSERT INTO support_messages (case_id, author_kind, author_user_id, body) VALUES ($1,$2,$3,$4) RETURNING id`, [caseId, kind, userId, body]))[0];
  await m.query(`UPDATE support_cases SET last_activity_at = now() WHERE id = $1`, [caseId]);
  return r.id;
}
const lockCase = async (m: EntityManager, id: string) => rowsOf<CaseRow>(await m.query(`SELECT * FROM support_cases WHERE id = $1 FOR UPDATE`, [id]))[0];
const supportAdmins = (m: EntityManager) => adminIdsWith(m, [Permission.ORDERS_MANAGE]);
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

export const SupportService = {
  // ----- customer -----
  async open(actor: Actor, orderId: string, input: { kind: CaseKind; description: string }, meta: RequestMeta) {
    const db = await getDataSource();
    const description = clean(input.description);
    if (description.length < 10) throw Errors.validation([{ field: "description", message: "Please describe the problem in at least 10 characters" }], "Please describe the problem in at least 10 characters");
    const id = await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      const completed = rowsOf<{ completed_at: Date | null }>(await m.query(`SELECT completed_at FROM orders WHERE id = $1`, [o.id]))[0].completed_at;
      const e = await reportEligibility(m, { ...o, completed_at: completed }, input.kind);
      if (!e.canReport) throw Errors.invalidState(e.reason ?? "This order cannot be reported");
      let row: { id: string; code: string } | undefined;
      for (let i = 0; i < 6 && !row; i++) {
        row = rowsOf<{ id: string; code: string }>(await m.query(
          `INSERT INTO support_cases (code, order_id, customer_user_id, vendor_id, kind, description) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (code) DO NOTHING RETURNING id, code`,
          [newCode(), o.id, actor.userId, o.vendor_id, input.kind, description]))[0];
      }
      if (!row) throw Errors.invalidState("Could not open the report, please try again");
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.SUPPORT_CASE_OPENED, entityType: "support_cases", entityId: row.id,
        summary: `${KIND_LABEL[input.kind]} reported on ${o.code}`, newValues: { kind: input.kind, code: row.code }, meta }, m);
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Problem reported on order ${o.code}`,
        body: `${KIND_LABEL[input.kind]}: ${description.slice(0, 160)} Please reply so ChooLink can decide quickly.`, url: `/vendor/support/${row.id}`, dedupeKey: `support-new:${row.id}`, data: { caseId: row.id, orderId: o.id }, push: { urgency: "high" } });
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await supportAdmins(m), title: `Support case ${row.code}: ${KIND_LABEL[input.kind]}`,
        body: `Order ${o.code} (${o.vendor_name}): ${description.slice(0, 200)}`, url: `/admin/support/${row.id}`, dedupeKey: `support-admin:${row.id}`, data: { caseId: row.id, needsAttention: true } });
      return row.id;
    });
    dispatchAfterCommit();
    return this.getMine(actor, id);
  },

  async listMine(actor: Actor, q: { page: number; limit: number; skip: number; open?: boolean }) {
    const db = await getDataSource();
    const w = q.open === undefined ? "" : q.open ? "AND c.status <> 'RESOLVED'" : "AND c.status = 'RESOLVED'";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM support_cases c WHERE c.customer_user_id = $1 ${w}`, [actor.userId]))[0].n;
    const rows = rowsOf<Joined>(await db.query(`${SELECT_CASE} WHERE c.customer_user_id = $1 ${w} ORDER BY c.last_activity_at DESC LIMIT $2 OFFSET $3`, [actor.userId, q.limit, q.skip]));
    return { items: await Promise.all(rows.map((r) => dto(db, r, "customer", false))), meta: page(q, total) };
  },
  async getMine(actor: Actor, id: string) {
    const db = await getDataSource();
    const c = rowsOf<Joined>(await db.query(`${SELECT_CASE} WHERE c.id = $1 AND c.customer_user_id = $2`, [id, actor.userId]))[0];
    if (!c) throw Errors.notFound("Report");
    return dto(db, c, "customer");
  },
  async customerMessage(actor: Actor, id: string, body: string) {
    const db = await getDataSource();
    const text = clean(body);
    await db.transaction(async (m) => {
      const c = await lockCase(m, id);
      if (!c || c.customer_user_id !== actor.userId) throw Errors.notFound("Report");
      if (c.status === "RESOLVED") throw Errors.invalidState("This report is closed. Open a new one if the problem is not solved.");
      const mid = await addMessage(m, c.id, "CUSTOMER", actor.userId, text);
      const code = rowsOf<{ code: string }>(await m.query(`SELECT code FROM orders WHERE id = $1`, [c.order_id]))[0].code;
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: await vendorMemberIds(m, c.vendor_id), vendorId: c.vendor_id, title: `New message on order ${code}`, body: text.slice(0, 200),
        url: `/vendor/support/${c.id}`, dedupeKey: `support-msg:${mid}`, data: { caseId: c.id } });
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await supportAdmins(m), title: `Customer replied on ${c.code}`, body: text.slice(0, 200), url: `/admin/support/${c.id}`, dedupeKey: `support-msg-admin:${mid}`, data: { caseId: c.id } });
    });
    dispatchAfterCommit();
    return this.getMine(actor, id);
  },
  async withdraw(actor: Actor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const c = await lockCase(m, id);
      if (!c || c.customer_user_id !== actor.userId) throw Errors.notFound("Report");
      if (c.status === "RESOLVED") return;
      await m.query(`UPDATE support_cases SET status = 'RESOLVED', resolution = 'WITHDRAWN', resolved_at = now(), last_activity_at = now() WHERE id = $1`, [c.id]);
      await addMessage(m, c.id, "SYSTEM", null, "The customer withdrew this report.");
      await writeAuditLog({ actorUserId: actor.userId, vendorId: c.vendor_id, category: AuditCategory.ORDER, action: AuditAction.SUPPORT_CASE_RESOLVED, entityType: "support_cases", entityId: c.id, summary: `${c.code} withdrawn`, meta }, m);
    });
    return this.getMine(actor, id);
  },

  // ----- vendor -----
  async listForVendor(vendorId: string, q: { page: number; limit: number; skip: number; open?: boolean }) {
    const db = await getDataSource();
    const w = q.open === undefined ? "" : q.open ? "AND c.status <> 'RESOLVED'" : "AND c.status = 'RESOLVED'";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM support_cases c WHERE c.vendor_id = $1 ${w}`, [vendorId]))[0].n;
    const rows = rowsOf<Joined>(await db.query(`${SELECT_CASE} WHERE c.vendor_id = $1 ${w} ORDER BY (c.status = 'RESOLVED'), c.last_activity_at DESC LIMIT $2 OFFSET $3`, [vendorId, q.limit, q.skip]));
    return { items: await Promise.all(rows.map((r) => dto(db, r, "vendor", false))), meta: page(q, total) };
  },
  async getForVendor(vendorId: string, id: string) {
    const db = await getDataSource();
    const c = rowsOf<Joined>(await db.query(`${SELECT_CASE} WHERE c.id = $1 AND c.vendor_id = $2`, [id, vendorId]))[0];
    if (!c) throw Errors.notFound("Report");
    return dto(db, c, "vendor");
  },
  /** The store's answer. `stance` ACCEPTS ("we got it wrong") or DISPUTES helps the decision; it never refunds anything by itself. */
  async vendorReply(actor: { userId: string; vendor: { vendorId: string } }, id: string, input: { body: string; stance?: "ACCEPTS" | "DISPUTES" }) {
    const db = await getDataSource();
    const text = clean(input.body);
    await db.transaction(async (m) => {
      const c = await lockCase(m, id);
      if (!c || c.vendor_id !== actor.vendor.vendorId) throw Errors.notFound("Report");
      if (c.status === "RESOLVED") throw Errors.invalidState("This report is closed.");
      const mid = await addMessage(m, c.id, "VENDOR", actor.userId, text);
      if (input.stance) await m.query(`UPDATE support_cases SET vendor_stance = $2 WHERE id = $1`, [c.id, input.stance]);
      const o = rowsOf<{ code: string; vendor_name: string }>(await m.query(`SELECT code, vendor_name FROM orders WHERE id = $1`, [c.order_id]))[0];
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: [c.customer_user_id], title: `${o.vendor_name} replied about order ${o.code}`, body: text.slice(0, 200), url: `/support/${c.id}`, dedupeKey: `support-msg:${mid}`, data: { caseId: c.id } });
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await supportAdmins(m), title: `${o.vendor_name} replied on ${c.code}${input.stance ? ` (${input.stance === "ACCEPTS" ? "accepts" : "disputes"})` : ""}`, body: text.slice(0, 200),
        url: `/admin/support/${c.id}`, dedupeKey: `support-msg-admin:${mid}`, data: { caseId: c.id } });
    });
    dispatchAfterCommit();
    return this.getForVendor(actor.vendor.vendorId, id);
  },

  // ----- administrator -----
  async adminList(q: { page: number; limit: number; skip: number; status?: string; kind?: string; vendorId?: string; search?: string }) {
    const db = await getDataSource();
    const args: unknown[] = []; const w: string[] = [];
    const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (q.status === "open") w.push(`c.status <> 'RESOLVED'`); else if (q.status) w.push(`c.status = ${add(q.status.toUpperCase())}`);
    if (q.kind) w.push(`c.kind = ${add(q.kind.toUpperCase())}`);
    if (q.vendorId) w.push(`c.vendor_id = ${add(q.vendorId)}`);
    if (q.search) w.push(`(c.code ILIKE ${add(`%${q.search}%`)} OR o.code ILIKE ${add(`%${q.search}%`)})`);
    const where = w.length ? `WHERE ${w.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM support_cases c JOIN orders o ON o.id = c.order_id ${where}`, args))[0].n;
    const rows = rowsOf<Joined>(await db.query(`${SELECT_CASE} ${where} ORDER BY (c.status = 'RESOLVED'), c.last_activity_at DESC LIMIT ${add(q.limit)} OFFSET ${add(q.skip)}`, args));
    return { items: await Promise.all(rows.map((r) => dto(db, r, "admin", false))), meta: page(q, total) };
  },
  async adminGet(id: string) {
    const db = await getDataSource();
    const c = rowsOf<Joined>(await db.query(`${SELECT_CASE} WHERE c.id = $1`, [id]))[0];
    if (!c) throw Errors.notFound("Report");
    const paid = rowsOf<{ paid: string; refunded: string }>(await db.query(
      `SELECT COALESCE((SELECT sum(amount_pesewas) FROM payments WHERE order_id = $1 AND status = 'PAID' AND NOT is_duplicate), 0)::text AS paid,
              COALESCE((SELECT sum(amount_pesewas + fee_kept_pesewas) FROM refunds WHERE order_id = $1 AND status <> 'FAILED'), 0)::text AS refunded`, [c.order_id]))[0];
    const refunds = rowsOf<{ id: string; amount_pesewas: number; status: string; reason: string }>(await db.query(`SELECT id, amount_pesewas, status, reason FROM refunds WHERE order_id = $1 ORDER BY created_at`, [c.order_id]));
    return { ...(await dto(db, c, "admin")), money: { paidGhs: pesewasToGhs(Number(paid.paid)), alreadyRefundedGhs: pesewasToGhs(Number(paid.refunded)), refunds: refunds.map((r) => ({ id: r.id, amountGhs: pesewasToGhs(r.amount_pesewas), status: r.status, reason: r.reason })) } };
  },
  async adminReply(actor: Actor, id: string, body: string) {
    const db = await getDataSource();
    const text = clean(body);
    await db.transaction(async (m) => {
      const c = await lockCase(m, id);
      if (!c) throw Errors.notFound("Report");
      if (c.status === "RESOLVED") throw Errors.invalidState("This report is already resolved.");
      const mid = await addMessage(m, c.id, "ADMIN", actor.userId, text);
      await m.query(`UPDATE support_cases SET status = 'IN_REVIEW' WHERE id = $1`, [c.id]);
      const o = rowsOf<{ code: string }>(await m.query(`SELECT code FROM orders WHERE id = $1`, [c.order_id]))[0];
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: [c.customer_user_id], title: `ChooLink replied about order ${o.code}`, body: text.slice(0, 200), url: `/support/${c.id}`, dedupeKey: `support-msg:${mid}`, data: { caseId: c.id } });
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: await vendorMemberIds(m, c.vendor_id), vendorId: c.vendor_id, title: `ChooLink replied about order ${o.code}`, body: text.slice(0, 200), url: `/vendor/support/${c.id}`, dedupeKey: `support-msg-v:${mid}`, data: { caseId: c.id } });
    });
    dispatchAfterCommit();
    return this.adminGet(id);
  },

  /** The decision. A refund is created in the same transaction that closes the case, so a case can never be closed without its refund, or refunded twice. */
  async resolve(actor: Actor, id: string, input: { outcome: "REFUND_FULL" | "REFUND_PARTIAL" | "NO_REFUND"; amountPesewas?: number; fault?: "VENDOR" | "PLATFORM"; note: string }, meta: RequestMeta) {
    const db = await getDataSource();
    const note = clean(input.note);
    const bad = (field: string, message: string) => Errors.validation([{ field, message }], message);
    if (note.length < 5) throw bad("note", "Write a short note for the customer and the store (at least 5 characters)");
    const refunds = input.outcome !== "NO_REFUND";
    if (refunds && !input.fault) throw bad("fault", "Say who caused the problem: VENDOR or PLATFORM (it decides who bears Paystack's fee)");
    if (input.outcome === "REFUND_PARTIAL" && (!input.amountPesewas || input.amountPesewas <= 0)) throw bad("amountGhs", "A partial refund needs an amount (amountGhs)");
    if (input.outcome !== "REFUND_PARTIAL" && input.amountPesewas !== undefined) throw bad("amountGhs", "amountGhs is only for a partial refund");
    let refundId: string | null = null;
    await db.transaction(async (m) => {
      const c = await lockCase(m, id);
      if (!c) throw Errors.notFound("Report");
      if (c.status === "RESOLVED") throw Errors.invalidState("This report is already resolved.");
      const o = await loadOrder(m, c.order_id, true);
      let amount: number | null = null;
      if (refunds) {
        if (input.outcome === "REFUND_FULL") {
          const done = Number(rowsOf<{ s: string }>(await m.query(`SELECT COALESCE(sum(amount_pesewas + fee_kept_pesewas), 0)::text AS s FROM refunds WHERE order_id = $1 AND status <> 'FAILED'`, [o.id]))[0].s);
          if (done > 0) throw Errors.invalidState("Part of this order was already refunded. Choose a partial refund with the amount still owed.");
        } else if (input.amountPesewas! > o.total_pesewas) throw bad("amountGhs", `A refund cannot be more than the order total of ${formatGhs(o.total_pesewas)}`);
        const r = await RefundService.create(m, { order: o, reason: `Support case ${c.code}: ${KIND_LABEL[c.kind]}`, initiatedBy: input.fault === "VENDOR" ? "VENDOR" : "ADMIN", userId: actor.userId,
          amount: input.outcome === "REFUND_PARTIAL" ? input.amountPesewas : undefined });
        refundId = r.id; amount = r.amount_pesewas;
      }
      await m.query(
        `UPDATE support_cases SET status = 'RESOLVED', resolution = $2, resolution_note = $3, refund_id = $4, refund_amount_pesewas = $5, fault = $6, resolved_by_user_id = $7, resolved_at = now(), last_activity_at = now() WHERE id = $1`,
        [c.id, input.outcome, note.slice(0, 500), refundId, amount, refunds ? input.fault : null, actor.userId]);
      await addMessage(m, c.id, "ADMIN", actor.userId, note);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: c.vendor_id, category: AuditCategory.ORDER, action: AuditAction.SUPPORT_CASE_RESOLVED, entityType: "support_cases", entityId: c.id,
        summary: `${c.code} resolved: ${input.outcome}${amount ? ` ${formatGhs(amount)}` : ""}`, newValues: { outcome: input.outcome, amount, fault: input.fault ?? null, refundId }, meta }, m);
      const headline = refunds ? `Report ${c.code} resolved: ${formatGhs(amount!)} will be refunded` : `Report ${c.code} resolved: no refund`;
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: [c.customer_user_id], title: headline, body: note.slice(0, 300), url: `/support/${c.id}`, dedupeKey: `support-done:${c.id}`, data: { caseId: c.id } });
      await notify(m, { type: NotificationType.SUPPORT_CASE, userIds: await vendorMemberIds(m, c.vendor_id), vendorId: c.vendor_id, title: headline, body: note.slice(0, 300), url: `/vendor/support/${c.id}`, dedupeKey: `support-done-v:${c.id}`, data: { caseId: c.id } });
    });
    dispatchAfterCommit();
    if (refundId) void RefundService.afterCreate(refundId);
    return this.adminGet(id);
  },
};
