import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { formatGhs, pesewasToGhs, rowsOf } from "@/lib/money/money";
import { PaystackApiError, PaystackClient, createRefund, fetchRefund, listRefundsForTransaction, parseRefundDeduction } from "@/lib/paystack";
import type { RefundDeduction } from "@/lib/paystack";
import { decideRefundDebt, splitRefund } from "./refundDebt";
import { adminIdsWith, dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { EmailService } from "@/lib/email/email.service";
import { Permission } from "@/lib/auth/permissions";
import { addWorkingDays, formatDay, workingDaysLabel } from "@/lib/time/workingDays";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import type { OrderRow } from "@/modules/order/order.shared";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";

type Initiator = "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM";
export type RefundStatus = "PENDING_APPROVAL" | "REQUESTED" | "PROCESSING" | "COMPLETED" | "FAILED" | "NEEDS_ATTENTION";
export const REFUND_STATUSES: RefundStatus[] = ["PENDING_APPROVAL", "REQUESTED", "PROCESSING", "COMPLETED", "FAILED", "NEEDS_ATTENTION"];

interface RefundRow {
  id: string; order_id: string; payment_id: string; amount_pesewas: number; reason: string; initiated_by: Initiator; initiated_by_user_id: string | null;
  status: RefundStatus; paystack_refund_id: string | null; attempts: number; last_error: string | null;
  due_by: Date | null; approved_by_user_id: string | null; approved_at: Date | null; alerts_sent_at: Date | null; last_reminded_at: Date | null;
  send_started_at: Date | null; completed_at: Date | null; created_at: Date; fee_kept_pesewas: number; vendor_fee_pesewas: number;
}
interface PayRef {
  /** amount_pesewas is what the payer was charged (order total + service fee). */
  id: string; reference: string; status: string; amount_pesewas: number; service_fee_pesewas: number; commission_pesewas: number; recovery_pesewas: number;
  payer_user_id: string | null; payer_phone: string | null; payer_email?: string | null; payer_name?: string | null; payer_kind: string; is_duplicate: boolean;
}
/** What create() hands back: the row plus the promise made to the payer, so callers can repeat it in their own messages. */
export type CreatedRefund = RefundRow & { workingDays: number; dueBy: Date; requiresApproval: boolean };

const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 720];
/** Open = still owed to the payer. */
const OPEN = `('PENDING_APPROVAL','REQUESTED','PROCESSING','FAILED','NEEDS_ATTENTION')`;
const client = () => new PaystackClient({ secretKey: env.paystackSecretKey, baseUrl: env.paystackBaseUrl });
const adminLink = (id: string) => `${env.frontendUrl}/admin/refunds/${id}`;
/** Guests pay with a generated address (pay+ref@guest domain): never e-mail those. */
const realEmail = (e: string | null | undefined) => (e && !e.toLowerCase().endsWith(`@${env.paymentGuestEmailDomain}`) ? e : null);

export const refundDto = (r: RefundRow & { order_code?: string; reference?: string; vendor_name?: string }, audience: "admin" | "customer" = "admin") => {
  const open = r.status !== "COMPLETED";
  const base = {
    id: r.id, orderId: r.order_id, orderCode: r.order_code ?? null, amountGhs: pesewasToGhs(r.amount_pesewas), reason: r.reason, status: r.status,
    dueBy: r.due_by, overdue: open && !!r.due_by && new Date(r.due_by) < new Date(), completedAt: r.completed_at, createdAt: r.created_at,
  };
  if (audience === "customer") return base;
  return {
    ...base, paymentReference: r.reference ?? null, vendorName: r.vendor_name ?? null, initiatedBy: r.initiated_by, attempts: r.attempts, lastError: r.last_error,
    approvedAt: r.approved_at, approvedByUserId: r.approved_by_user_id,
  };
};

async function adminEmails(m: EntityManager, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = (await m.query(`SELECT email FROM users WHERE id = ANY($1::uuid[]) AND email IS NOT NULL`, [ids])) as { email: string }[];
  return [...new Set(rows.map((r) => r.email))];
}
/**
 * Before a refund is marked "paid by hand": is Paystack still holding (or already done with) a refund of ours for it? If so, paying
 * by hand as well would refund the customer twice. Returns the reason to refuse, or null when it is safe. Only a refund that never
 * reached Paystack, or one Paystack reports as failed, may be paid by hand. If Paystack cannot be asked, it refuses rather than guess.
 */
async function blockedByPaystack(r: { id: string; paystack_refund_id: string | null; send_started_at: Date | null; reference: string; paystack_transaction_id: string | null }): Promise<string | null> {
  if (!env.paystackSecretKey) return null;
  if (!r.paystack_refund_id && !r.send_started_at) return null;
  try {
    let status: string | null = null;
    if (r.paystack_refund_id) status = String((await fetchRefund(client(), r.paystack_refund_id)).status);
    else {
      const list = await listRefundsForTransaction(client(), r.paystack_transaction_id ?? r.reference);
      const ours = list.find((x) => typeof x.merchant_note === "string" && x.merchant_note.includes(r.id));
      status = ours ? String(ours.status) : null;
    }
    if (status === null || status === "failed") return null;
    return `Paystack already has a refund for this payment (status: ${status}). Paying by hand as well would refund the customer twice. Let Paystack finish it, or cancel it on the Paystack dashboard first.`;
  } catch {
    return "ChooLink could not check Paystack to see whether this refund was already sent, so it cannot be marked as paid by hand yet. Check the Paystack dashboard, then try again.";
  }
}
const refundAdmins = (m: EntityManager) => adminIdsWith(m, [Permission.PAYMENTS_MANAGE]);
const sendAll = async (to: string[], p: Parameters<typeof EmailService.sendNotice>[1]) => { for (const e of to) await EmailService.sendNotice(e, p); };

/**
 * Refunds go back to the payer's original payment method through Paystack (never as ChooLink credit, because the payer may be a guest).
 *
 * Life: PENDING_APPROVAL (recorded; the platform team must approve) -> REQUESTED (approved, being sent) -> PROCESSING (Paystack accepted it)
 *       -> COMPLETED (refund.processed). Sending problems end in NEEDS_ATTENTION; an administrator retries or records a manual refund.
 *       With refunds.require_approval = false the first step is skipped.
 *
 * Who is told what, every time a refund is created (order rejected by the vendor, not accepted in time, cancelled, extra payment...):
 *  - administrators with PAYMENTS_MANAGE (super administrators included): in-app "needs attention" alert + push + e-mail with a link;
 *  - the payer (registered or guest): in-app + push when registered, SMS to the phone they paid with, e-mail when they gave a real one,
 *    saying why, how much, and that the ChooLink team will refund it within refunds.working_days working days (the date is stored as due_by).
 * Every day, administrators get one reminder listing refunds due within a day or already late; failed refunds alert them at once.
 *
 * Money: Paystack takes refunds out of ChooLink's balance, while the vendor's share was settled to the vendor. So for a refund of R out
 * of a payment of T the ledger records REFUND R, COMMISSION_REVERSED (ChooLink's part) and VENDOR_RECOVERY_DUE (the vendor's part, plus
 * any earlier debt this payment had paid off). What the vendor owes is taken back automatically from its next payments.
 * When the customer paid the Paystack fee, T includes that service fee and the payer gets it back too (SERVICE_FEE_REVERSED, ChooLink's
 * part): the vendor never owes any of it. Paystack does not return its own fee on a refund, so ChooLink bears it, as it does when it pays the fee.
 */
export const RefundService = {
  /**
   * Records a refund INSIDE the caller's transaction (the payment row is locked) and queues the in-app/push/SMS messages with it.
   * After commit the caller MUST call afterCreate(id) (e-mails, and the Paystack call when approval is not required); the cron job
   * catches up if that never happens.
   * skipPayerNotice: the caller tells the payer itself in the same words (the customer paid for their own order and gets the
   * "order rejected" message, which already carries the refund promise), so the payer is not messaged twice.
   */
  async create(m: EntityManager, input: { order: OrderRow; payment?: PayRef; amount?: number; reason: string; initiatedBy: Initiator; userId: string | null; markOrder?: boolean; skipPayerNotice?: boolean }): Promise<CreatedRefund> {
    const payment = input.payment ?? rowsOf<PayRef>(await m.query(
      `SELECT * FROM payments WHERE order_id = $1 AND status = 'PAID' AND NOT is_duplicate FOR UPDATE`, [input.order.id]))[0];
    if (!payment || payment.status !== "PAID") throw appError(ErrorCodes.REFUND_NOT_ALLOWED, "There is no completed payment to refund on this order.", 409, "refund_not_allowed");
    const already = rowsOf<{ s: string }>(await m.query(
      `SELECT COALESCE(sum(amount_pesewas + fee_kept_pesewas), 0)::text AS s FROM refunds WHERE payment_id = $1 AND status <> 'FAILED'`, [payment.id]))[0].s;
    const left = payment.amount_pesewas - Number(already);
    // Refund-fee setting: only for a refund of the whole payment where the customer paid a Paystack fee on top. The goods are always refunded in full.
    const fees = input.amount === undefined && Number(already) === 0 && !payment.is_duplicate ? await this.feePlan(m, payment, input.initiatedBy) : { customerKeeps: 0, vendorFee: 0 };
    const feeKept = fees.customerKeeps;
    const amount = input.amount ?? left - feeKept;
    if (amount <= 0 || amount > left) throw appError(ErrorCodes.REFUND_NOT_ALLOWED, `At most ${formatGhs(Math.max(0, left))} can still be refunded on this payment.`, 409, "refund_not_allowed");

    const workingDays = await PlatformSettingService.value("refunds.working_days", m);
    const requiresApproval = await PlatformSettingService.value("refunds.require_approval", m);
    const dueBy = addWorkingDays(new Date(), workingDays);
    const r = rowsOf<RefundRow>(await m.query(
      `INSERT INTO refunds (order_id, payment_id, amount_pesewas, reason, initiated_by, initiated_by_user_id, status, due_by, fee_kept_pesewas, vendor_fee_pesewas, vendor_fee_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [input.order.id, payment.id, amount, input.reason.slice(0, 300), input.initiatedBy, input.userId, requiresApproval ? "PENDING_APPROVAL" : "REQUESTED", dueBy, feeKept, fees.vendorFee, fees.vendorFee > 0 ? "PENDING" : null]))[0];
    if (input.markOrder !== false) await m.query(`UPDATE orders SET payment_status = 'REFUND_PENDING' WHERE id = $1`, [input.order.id]);
    await writeAuditLog({ actorUserId: input.userId, vendorId: input.order.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_CREATED, entityType: "refunds", entityId: r.id,
      summary: `Refund of ${formatGhs(amount)} for order ${input.order.code}: ${input.reason}`, newValues: { amount, initiatedBy: input.initiatedBy, status: r.status, dueBy } }, m);

    // Platform team: "needs attention".
    const when = `${workingDaysLabel(workingDays)} (by ${formatDay(dueBy)})`;
    await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await refundAdmins(m),
      title: requiresApproval ? `Refund to approve: ${formatGhs(amount)}` : `Refund started: ${formatGhs(amount)}`,
      body: `Order ${input.order.code} (${input.order.vendor_name}): ${input.reason}. ${requiresApproval ? "Approve it so the money goes back" : "It is being sent automatically"}; the payer was promised ${when}.`,
      url: `/admin/refunds/${r.id}`, dedupeKey: `refund-new:${r.id}`, data: { refundId: r.id, orderId: input.order.id, needsAttention: requiresApproval }, push: { urgency: "high" } });

    // The person who paid. When the caller already told the customer (who paid themselves), only an SMS to a different phone is added.
    const smsTo = payment.payer_phone && !(input.skipPayerNotice && payment.payer_phone === input.order.recipient_phone) ? payment.payer_phone : null;
    const inAppTo = payment.payer_user_id && !input.skipPayerNotice ? [payment.payer_user_id] : [];
    if (inAppTo.length || smsTo) {
      const body = `Order ${input.order.code}: ${input.reason}. The ChooLink team will refund ${formatGhs(amount)} to the account you paid with within ${when}.${feeKept > 0 ? ` The ${formatGhs(feeKept)} payment processing fee is not refundable.` : ""}`;
      const sms = `ChooLink: order ${input.order.code} ${smsReason(input.reason)}. ${formatGhs(amount)} will be refunded to the account you paid with within ${when}.${feeKept > 0 ? ` The ${formatGhs(feeKept)} processing fee is not refundable.` : ""}`;
      await notify(m, { type: NotificationType.REFUND_UPDATE, userIds: inAppTo, title: "Your money will be refunded", body,
        url: payment.payer_user_id && payment.payer_user_id === input.order.customer_user_id ? `/orders/${input.order.id}` : `/payments/${payment.reference}`,
        dedupeKey: `refund-created:${r.id}`, data: { refundId: r.id, dueBy }, sms: smsTo ? { to: [smsTo], orderId: input.order.id, body: sms } : undefined });
    }
    return { ...r, workingDays, dueBy, requiresApproval };
  },

  /**
   * Who bears Paystack's fee (which Paystack never returns on a refund), by the `refunds.customer_fee_policy` setting. Only for a refund of a
   * whole payment, never for the goods or delivery money, which always go back in full.
   *  AUTO (fair: whoever caused it pays): the customer cancelled -> the customer keeps no more than Paystack's cost, out of the fee they paid;
   *       the vendor caused it (rejected, cancelled, no answer in time) -> the vendor bears Paystack's cost (charged later, only if Paystack has not
   *       already taken it from their payout: see PaystackSyncService); an administrator's decision -> ChooLink bears it.
   *  FULL: ChooLink always bears it.  KEEP_PAYSTACK_COST / KEEP_FEE: the customer always bears it (out of the fee they paid, if they paid one).
   */
  async feePlan(m: EntityManager, payment: { id: string; amount_pesewas: number; service_fee_pesewas: number; vendor_share_pesewas?: number }, by: Initiator): Promise<{ customerKeeps: number; vendorFee: number }> {
    const policy = (await PlatformSettingService.value("refunds.customer_fee_policy", m)) as string;
    const fee = payment.service_fee_pesewas;
    const real = Number(rowsOf<{ t: string }>(await m.query(`SELECT COALESCE(sum(amount_pesewas), 0)::text AS t FROM ledger_entries WHERE payment_id = $1 AND entry_type = 'PROVIDER_FEE'`, [payment.id]))[0].t);
    const cost = real > 0 ? real : Math.round((payment.amount_pesewas * 195) / 10_000); // Paystack's local-card rate when its real fee is not recorded
    const customerKeeps = (mode: string) => (fee > 0 ? (mode === "KEEP_FEE" ? fee : Math.min(fee, cost)) : 0);
    if (policy === "KEEP_FEE" || policy === "KEEP_PAYSTACK_COST") return { customerKeeps: customerKeeps(policy), vendorFee: 0 };
    if (policy !== "AUTO") return { customerKeeps: 0, vendorFee: 0 };
    if (by === "CUSTOMER") return { customerKeeps: customerKeeps("KEEP_PAYSTACK_COST"), vendorFee: 0 };
    if (by === "VENDOR" || by === "SYSTEM") return { customerKeeps: 0, vendorFee: Math.max(0, Math.min(cost, payment.vendor_share_pesewas ?? cost)) };
    return { customerKeeps: 0, vendorFee: 0 };
  },

  /** E-mail every administrator who manages payments (for money problems outside a refund row). Never throws. */
  async emailAdmins(p: Parameters<typeof EmailService.sendNotice>[1]) {
    try {
      const db = await getDataSource();
      await sendAll(await adminEmails(db.manager, await refundAdmins(db.manager)), { footer: "You get this because you manage payments on ChooLink.", ...p });
    } catch (e) { console.error("admin e-mail failed", e instanceof Error ? e.message : e); }
  },

  /** Wording callers use in their own messages: " Your GH₵25.00 will be refunded ... within 3 working days (by Wednesday 2 December)." */
  promise(r: CreatedRefund, whose: "yours" | "payer" = "yours") {
    const when = `within ${workingDaysLabel(r.workingDays)} (by ${formatDay(r.dueBy)})`;
    return whose === "yours"
      ? ` The ChooLink team will refund your ${formatGhs(r.amount_pesewas)} to the account you paid with ${when}.`
      : ` The ${formatGhs(r.amount_pesewas)} that was paid will be refunded to the person who paid ${when}.`;
  },

  /** After the creating transaction committed: e-mails, then (when no approval is needed) the Paystack call. Never throws. */
  async afterCreate(refundId: string | null | undefined): Promise<void> {
    if (!refundId) return;
    try {
      await this.sendAlerts(refundId);
      const db = await getDataSource();
      const s = rowsOf<{ status: string }>(await db.query(`SELECT status FROM refunds WHERE id = $1`, [refundId]))[0];
      if (s?.status === "REQUESTED") await this.process(refundId);
    } catch (e) {
      console.error("refund follow-up failed", e instanceof Error ? e.message : e);
    }
  },

  /** E-mails for a new refund (administrators and payer). Claimed first, so they go out once even if two workers race. */
  async sendAlerts(refundId: string): Promise<boolean> {
    const db = await getDataSource();
    const r = rowsOf<RefundRow & { code: string; vendor_name: string; payer_email: string; payer_user_id: string | null; customer_user_id: string; payer_name: string | null }>(await db.query(
      `UPDATE refunds r SET alerts_sent_at = now() FROM orders o, vendors v, payments p
        WHERE r.id = $1 AND r.alerts_sent_at IS NULL AND o.id = r.order_id AND v.id = o.vendor_id AND p.id = r.payment_id
       RETURNING r.*, o.code, o.customer_user_id, v.name AS vendor_name, p.payer_email, p.payer_user_id, p.payer_name`, [refundId]))[0];
    if (!r) return false;
    const due = r.due_by ? formatDay(new Date(r.due_by)) : null;
    const pending = r.status === "PENDING_APPROVAL";
    const admins = await adminEmails(db.manager, await refundAdmins(db.manager));
    await sendAll(admins, {
      subject: `${env.appName}: ${pending ? "refund to approve" : "refund started"}, ${formatGhs(r.amount_pesewas)} for order ${r.code}`,
      title: pending ? "A refund needs your approval" : "A refund was started",
      intro: `Order ${r.code} from ${r.vendor_name}: ${r.reason}. Amount: ${formatGhs(r.amount_pesewas)}.${due ? ` The payer was told to expect it by ${due}.` : ""} ${pending ? "Open the refund to approve it, or record it if you paid it back another way." : "It is being sent back through Paystack; you will be told if it fails."}`,
      actionLabel: "Open the refund", actionUrl: adminLink(r.id),
      footer: "You get this because you manage payments on ChooLink.",
    });
    const payerEmail = realEmail(r.payer_email);
    if (payerEmail) {
      await EmailService.sendNotice(payerEmail, {
        subject: `${env.appName}: your ${formatGhs(r.amount_pesewas)} for order ${r.code} will be refunded`,
        title: "Your money will be refunded",
        intro: `${r.payer_name ? `Hi ${r.payer_name}, o` : "O"}rder ${r.code} from ${r.vendor_name} ${isSupportReason(r.reason) ? `- we looked into your report (${r.reason.replace(/^Support case [A-Z0-9-]+: /, "")}).` : `did not go ahead: ${r.reason}.`} The ChooLink team will refund ${formatGhs(r.amount_pesewas)} to the account or Mobile Money wallet you paid with${due ? ` by ${due}` : ""}. Your bank or network may take a little longer to show it.`,
        footer: "You do not need to do anything. Reply to this e-mail or contact ChooLink support if you have a question.",
      });
    }
    return true;
  },

  /** Administrator: let the money go back. PENDING_APPROVAL -> REQUESTED, then sent to Paystack straight away. */
  async approve(refundId: string, userId: string) {
    const db = await getDataSource();
    const r = rowsOf<RefundRow & { code: string }>(await db.query(
      `UPDATE refunds r SET status = 'REQUESTED', approved_by_user_id = $2, approved_at = now(), next_attempt_at = now(), last_error = NULL
         FROM orders o WHERE r.id = $1 AND o.id = r.order_id AND r.status = 'PENDING_APPROVAL' RETURNING r.*, o.code`, [refundId, userId]))[0];
    if (!r) {
      const exists = rowsOf<{ status: string }>(await db.query(`SELECT status FROM refunds WHERE id = $1`, [refundId]))[0];
      if (!exists) throw Errors.notFound("Refund");
      throw Errors.invalidState(`This refund is already ${exists.status.toLowerCase().replace(/_/g, " ")}; only a refund waiting for approval can be approved.`);
    }
    await writeAuditLog({ actorUserId: userId, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_APPROVED, entityType: "refunds", entityId: r.id,
      summary: `Refund of ${formatGhs(r.amount_pesewas)} for ${r.code} approved`, oldValues: { status: "PENDING_APPROVAL" }, newValues: { status: "REQUESTED" } });
    // The "Refund to approve" alert is done: clear it for every administrator so nobody keeps seeing it as unread work.
    await db.query(`UPDATE notifications SET read_at = now() WHERE type = 'ADMIN_ALERT' AND read_at IS NULL AND data->>'refundId' = $1 AND (data->>'needsAttention')::boolean IS TRUE AND dedupe_key = $2`, [r.id, `refund-new:${r.id}`]);
    await this.process(r.id);
    return this.get(r.id);
  },

  /**
   * Sends a REQUESTED refund to Paystack, at most once. Safe to call repeatedly and concurrently (the row is claimed first).
   * send_started_at is written BEFORE calling Paystack. If a later attempt finds it set without a Paystack refund id (the process died,
   * or saving the answer failed, after Paystack may already have accepted it), it first asks Paystack for this transaction's refunds
   * and adopts ours (merchant_note carries our id) instead of sending again. If Paystack cannot be asked, it waits; it never re-sends blind.
   */
  async process(refundId: string): Promise<void> {
    if (!env.paystackSecretKey) return;
    const db = await getDataSource();
    const claimed = rowsOf<RefundRow & { reference: string; paystack_transaction_id: string | null }>(await db.query(
      `UPDATE refunds r SET attempts = attempts + 1, next_attempt_at = now() + interval '10 minutes'
         FROM payments p WHERE r.id = $1 AND p.id = r.payment_id AND r.status = 'REQUESTED' AND r.next_attempt_at <= now()
       RETURNING r.*, p.reference, p.paystack_transaction_id`, [refundId]))[0];
    if (!claimed) return;
    const note = `ChooLink refund ${claimed.id}`;

    if (claimed.send_started_at && !claimed.paystack_refund_id) {
      let existing: { id: number; status: string } | null = null;
      try {
        const list = await listRefundsForTransaction(client(), claimed.paystack_transaction_id ?? claimed.reference);
        const ours = list.find((x) => typeof x.merchant_note === "string" && x.merchant_note.includes(claimed.id));
        existing = ours ? { id: ours.id, status: String(ours.status) } : null;
      } catch (e) {
        const msg = `Could not check Paystack for an earlier attempt: ${e instanceof Error ? e.message : "error"}`.slice(0, 300);
        if (claimed.attempts >= BACKOFF_MINUTES.length) await this.markNeedsAttention(claimed.id, `${msg}. Check the Paystack dashboard before retrying.`);
        else await db.query(`UPDATE refunds SET last_error = $2, next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`, [claimed.id, msg, BACKOFF_MINUTES[claimed.attempts - 1]]);
        return;
      }
      if (existing) {
        await db.query(`UPDATE refunds SET status = CASE WHEN status IN ('COMPLETED','NEEDS_ATTENTION') THEN status ELSE 'PROCESSING' END, paystack_refund_id = COALESCE(paystack_refund_id, $2), last_error = NULL, next_attempt_at = now() + interval '30 minutes' WHERE id = $1`, [claimed.id, existing.id]);
        if (existing.status === "processed") await this.complete(claimed.id);
        else if (existing.status === "failed") await this.markNeedsAttention(claimed.id, "Paystack reported the refund as failed");
        return;
      }
    }

    try {
      await db.query(`UPDATE refunds SET send_started_at = now() WHERE id = $1`, [claimed.id]);
      const res = await createRefund(client(), { transaction: claimed.reference, amount: claimed.amount_pesewas, currency: "GHS",
        customer_note: claimed.reason.slice(0, 100), merchant_note: note });
      // The webhook can land before this line (Paystack is fast): it may already have saved the id and completed the refund. Never move a COMPLETED refund back.
      await db.query(`UPDATE refunds SET status = CASE WHEN status IN ('COMPLETED','NEEDS_ATTENTION') THEN status ELSE 'PROCESSING' END, paystack_refund_id = COALESCE(paystack_refund_id, $2), last_error = NULL, next_attempt_at = now() + interval '30 minutes' WHERE id = $1`, [claimed.id, res.id]);
      if (res.status === "processed") await this.complete(claimed.id);
      await writeAuditLog({ category: AuditCategory.PAYMENT, action: AuditAction.REFUND_RETRIED, entityType: "refunds", entityId: claimed.id, summary: `Refund sent to Paystack (attempt ${claimed.attempts})` });
    } catch (err) {
      const msg = (err instanceof Error ? err.message : "Refund failed").slice(0, 300);
      // A clear 4xx answer means Paystack did NOT create the refund: the next attempt may send again without checking first.
      const rejected = err instanceof PaystackApiError && err.statusCode !== null && err.statusCode >= 400 && err.statusCode < 500;
      if (rejected) await db.query(`UPDATE refunds SET send_started_at = NULL WHERE id = $1`, [claimed.id]);
      const permanent = rejected && (err as PaystackApiError).statusCode !== 429;
      const giveUp = permanent || claimed.attempts >= BACKOFF_MINUTES.length;
      if (giveUp) await this.markNeedsAttention(claimed.id, msg);
      else await db.query(`UPDATE refunds SET last_error = $2, next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`, [claimed.id, msg, BACKOFF_MINUTES[claimed.attempts - 1]]);
    }
  },

  /** The money is back with the payer: ledger entries, order and contribution states, notifications. Runs once per refund. */
  async complete(refundId: string): Promise<void> {
    const db = await getDataSource();
    // What Paystack says it took back from payouts decides whether the vendor owes anything (see decideRefundDebt). Asked BEFORE the
    // transaction (a network call must not hold row locks). If Paystack cannot answer, nobody is charged and an administrator is told.
    let deduction: RefundDeduction | null = null;
    const pre = rowsOf<{ paystack_refund_id: string | null; status: string }>(await db.query(`SELECT paystack_refund_id, status FROM refunds WHERE id = $1`, [refundId]))[0];
    // A refund paid by hand (never sent to Paystack) took nothing out of payouts: the vendor's share is owed, exactly as before.
    if (pre && pre.status !== "COMPLETED" && !pre.paystack_refund_id) deduction = { status: "manual", amountPesewas: null, deductedPesewas: 0, fullyDeducted: false, refundedAt: null };
    if (pre && pre.status !== "COMPLETED" && pre.paystack_refund_id && env.paystackSecretKey) {
      try { deduction = parseRefundDeduction(await fetchRefund(client(), pre.paystack_refund_id)); } catch { deduction = null; }
      // Paystack's refund failed and the administrator paid the customer by hand: nothing was taken from payouts.
      if (deduction && deduction.status === "failed") deduction = { status: "manual", amountPesewas: null, deductedPesewas: 0, fullyDeducted: false, refundedAt: null };
    }
    let mismatch: { code: string; ours: number; theirs: number; id: string } | null = null;
    await db.transaction(async (m) => {
      const r = rowsOf<RefundRow>(await m.query(`SELECT * FROM refunds WHERE id = $1 FOR UPDATE`, [refundId]))[0];
      if (!r || r.status === "COMPLETED") return;
      const p = rowsOf<PayRef & { order_id: string }>(await m.query(`SELECT * FROM payments WHERE id = $1`, [r.payment_id]))[0];
      const o = rowsOf<{ id: string; code: string; vendor_id: string; customer_user_id: string; status: string }>(await m.query(`SELECT id, code, vendor_id, customer_user_id, status FROM orders WHERE id = $1 FOR UPDATE`, [r.order_id]))[0];
      await m.query(`UPDATE refunds SET status = 'COMPLETED', completed_at = now(), last_error = NULL WHERE id = $1`, [r.id]);
      // A refund hands back what the payer was charged. If the customer paid the Paystack fee, part of it is that service fee, which was
      // ChooLink's alone (never the vendor's). The rest is the order itself: commission, recovery of an older debt, and the vendor's share.
      const { feePart, commissionPart, recoveryPart, vendorPart } = splitRefund(p, r.amount_pesewas, r.fee_kept_pesewas);
      const decision = decideRefundDebt({ feePart, goodsPart: r.amount_pesewas - feePart, commissionPart, recoveryPart, vendorPart }, r.amount_pesewas, deduction);
      const entry = (type: string, amount: number, note?: string) => amount > 0 || type === "REFUND"
        ? m.query(`INSERT INTO ledger_entries (entry_type, vendor_id, order_id, payment_id, refund_id, amount_pesewas, note) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
          [type, o.vendor_id, o.id, p.id, r.id, amount, note ?? null]) : Promise.resolve();
      await entry("REFUND", r.amount_pesewas);
      await entry("COMMISSION_REVERSED", commissionPart);
      await entry("SERVICE_FEE_REVERSED", feePart, "Paystack fee paid by the customer, given back with the refund");
      await entry("VENDOR_RECOVERY_DUE", decision.debtNow, `Refund debt: ${decision.note}`.slice(0, 200));
      await m.query(`UPDATE refunds SET paystack_deducted_pesewas = $2, paystack_fully_deducted = $3, paystack_status = $4, paystack_checked_at = now(),
                       debt_status = $5, debt_pesewas = $6, debt_note = $7 WHERE id = $1`,
        [r.id, deduction?.deductedPesewas ?? null, deduction?.fullyDeducted ?? null, deduction?.status ?? null, decision.status, decision.debtNow, decision.note.slice(0, 300)]);
      // The vendor is told what will be taken from their next payments (only when something is really owed); a store owing too much stops taking orders.
      await VendorDebtService.onRefundCharged(m, { vendorId: o.vendor_id, orderCode: o.code, refundId: r.id, charged: decision.debtNow });
      // Paystack refunded a different amount than the one we asked for: the customer was not given back what the books say. Booked as ours; people must look.
      if (deduction && deduction.status !== "manual" && deduction.amountPesewas !== null && deduction.amountPesewas !== r.amount_pesewas) {
        mismatch = { code: o.code, ours: r.amount_pesewas, theirs: deduction.amountPesewas, id: r.id };
        await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await refundAdmins(m), title: `Check refund of ${o.code}: amount differs`,
          body: `ChooLink asked Paystack to refund ${formatGhs(r.amount_pesewas)}, but Paystack's record says ${formatGhs(deduction.amountPesewas)}. Open the refund on the Paystack dashboard and compare.`,
          url: `/admin/refunds/${r.id}`, dedupeKey: `refund-amount:${r.id}`, data: { refundId: r.id, orderId: o.id, needsAttention: true }, push: { urgency: "high" } });
      }
      if (decision.status === "NEEDS_REVIEW") {
        await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await refundAdmins(m), title: `Check refund of ${o.code}: Paystack's deduction unknown`,
          body: `The ${formatGhs(r.amount_pesewas)} refund went back to the payer, but Paystack has not said how much it took back from payouts, so ${formatGhs(vendorPart)} was NOT charged to the vendor yet. It is re-checked automatically; look at the Paystack dashboard if it stays like this.`,
          url: `/admin/refunds/${r.id}`, dedupeKey: `refund-review:${r.id}`, data: { refundId: r.id, orderId: o.id, needsAttention: true } });
      }
      if (!p.is_duplicate) {
        const totals = rowsOf<{ refunded: string }>(await m.query(`SELECT COALESCE(sum(amount_pesewas + fee_kept_pesewas), 0)::text AS refunded FROM refunds WHERE payment_id = $1 AND status = 'COMPLETED'`, [p.id]))[0];
        await m.query(`UPDATE orders SET payment_status = $2 WHERE id = $1`, [o.id, Number(totals.refunded) >= p.amount_pesewas ? "REFUNDED" : "PARTIALLY_REFUNDED"]);
        await m.query(`UPDATE contributions SET status = 'REFUNDED' WHERE payment_id = $1`, [p.id]);
      }
      await writeAuditLog({ vendorId: o.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_COMPLETED, entityType: "refunds", entityId: r.id, summary: `Refund of ${formatGhs(r.amount_pesewas)} completed for ${o.code}` }, m);
      const done = `${formatGhs(r.amount_pesewas)} for order ${o.code} has been refunded to the account you paid with. Your bank or Mobile Money provider may take a few days to show it.`;
      await notify(m, { type: NotificationType.REFUND_UPDATE, userIds: p.payer_user_id ? [p.payer_user_id] : [], title: "Refund completed", body: done,
        url: p.payer_user_id === o.customer_user_id ? `/orders/${o.id}` : `/payments/${p.reference}`, dedupeKey: `refund-done:${r.id}`,
        sms: p.payer_phone ? { to: [p.payer_phone], orderId: o.id, body: `ChooLink: your ${formatGhs(r.amount_pesewas)} for order ${o.code} has been refunded to the account you paid with.` } : undefined });
    });
    dispatchAfterCommit();
    const mm = mismatch as { code: string; ours: number; theirs: number; id: string } | null;
    if (mm) await this.emailAdmins({ subject: `${env.appName}: refund amount differs for order ${mm.code}`, title: "A refund amount differs from Paystack",
      intro: `ChooLink asked Paystack to refund ${formatGhs(mm.ours)} for order ${mm.code}, but Paystack's record says ${formatGhs(mm.theirs)}. The refund is recorded as ${formatGhs(mm.ours)}. Compare it on the Paystack dashboard and correct the customer or the books.`,
      actionLabel: "Open the refund", actionUrl: adminLink(mm.id) });
  },

  /** Sending failed for good (or Paystack reported a failure): administrators are alerted at once, in the app, by push and by e-mail. */
  async markNeedsAttention(refundId: string, error: string) {
    const db = await getDataSource();
    let alert: { id: string; code: string; amount: number } | null = null;
    let adminIds: string[] = [];
    await db.transaction(async (m) => {
      const r = rowsOf<RefundRow & { code: string }>(await m.query(
        `UPDATE refunds r SET status = 'NEEDS_ATTENTION', last_error = $2 FROM orders o WHERE r.id = $1 AND o.id = r.order_id AND r.status IN ('REQUESTED','PROCESSING','FAILED') RETURNING r.*, o.code`, [refundId, error.slice(0, 300)]))[0];
      if (!r) return;
      await writeAuditLog({ category: AuditCategory.PAYMENT, action: AuditAction.REFUND_FAILED, entityType: "refunds", entityId: r.id, summary: `Refund for ${r.code} needs attention: ${error}` }, m);
      adminIds = await refundAdmins(m);
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: adminIds, title: "A refund needs attention",
        body: `The ${formatGhs(r.amount_pesewas)} refund for order ${r.code} could not be completed: ${error}`, url: `/admin/refunds/${r.id}`,
        dedupeKey: `refund-attn:${r.id}:${r.attempts}`, data: { refundId: r.id, needsAttention: true }, push: { urgency: "high" } });
      alert = { id: r.id, code: r.code, amount: r.amount_pesewas };
    });
    dispatchAfterCommit();
    const a = alert as { id: string; code: string; amount: number } | null;
    if (a) {
      await sendAll(await adminEmails(db.manager, adminIds), {
        subject: `${env.appName}: refund failed for order ${a.code}`, title: "A refund needs attention",
        intro: `The ${formatGhs(a.amount)} refund for order ${a.code} could not be sent back through Paystack: ${error}. Check the Paystack balance, then retry it, or record it if you paid it back another way.`,
        actionLabel: "Open the refund", actionUrl: adminLink(a.id), footer: "You get this because you manage payments on ChooLink.",
      });
    }
  },

  /** Webhook: refund.processed / refund.failed / refund.pending. Matched by Paystack refund id, then by transaction reference. */
  async onWebhook(event: string, data: Record<string, unknown>) {
    const db = await getDataSource();
    const prId = data.id ?? (data as { refund_id?: unknown }).refund_id;
    const txRef = typeof data.transaction_reference === "string" ? data.transaction_reference
      : typeof (data.transaction as { reference?: unknown } | undefined)?.reference === "string" ? (data.transaction as { reference: string }).reference : null;
    const r = rowsOf<{ id: string }>(await db.query(
      `SELECT r.id FROM refunds r JOIN payments p ON p.id = r.payment_id
        WHERE (r.paystack_refund_id::text = $1::text) OR ($2::text IS NOT NULL AND p.reference = $2 AND r.status = 'PROCESSING')
        ORDER BY (r.paystack_refund_id::text = $1::text) DESC, r.created_at LIMIT 1`, [prId === undefined || prId === null ? null : String(prId), txRef]))[0];
    if (!r) {
      // The webhook can arrive while we are still saving Paystack's answer (the refund was sent, its id is not stored yet, status still REQUESTED).
      // Match it only when it is unambiguous: one sent refund of that payment with no Paystack id yet. Otherwise the 1-hour poll still finishes it.
      if (txRef && prId !== undefined && prId !== null && /^\d{1,18}$/.test(String(prId))) {
        const early = rowsOf<{ id: string }>(await db.query(
          `SELECT r.id FROM refunds r JOIN payments p ON p.id = r.payment_id
            WHERE p.reference = $1 AND r.status = 'REQUESTED' AND r.send_started_at IS NOT NULL AND r.paystack_refund_id IS NULL`, [txRef]));
        if (early.length === 1) {
          const saved = rowsOf<{ id: string }>(await db.query(
            `UPDATE refunds SET paystack_refund_id = $2::bigint WHERE id = $1 AND status = 'REQUESTED' AND paystack_refund_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM refunds x WHERE x.paystack_refund_id = $2::bigint) RETURNING id`, [early[0].id, String(prId)]));
          if (saved.length) {
            if (event === "refund.processed") await this.complete(saved[0].id);
            else if (event === "refund.failed") await this.markNeedsAttention(saved[0].id, "Paystack reported the refund as failed");
          }
        }
      }
      return;
    }
    if (event === "refund.processed") await this.complete(r.id);
    else if (event === "refund.failed") await this.markNeedsAttention(r.id, "Paystack reported the refund as failed");
  },

  /**
   * Cron: e-mails that were missed, the daily reminder, then (with Paystack configured) send approved refunds and poll ones Paystack
   * has been processing for a while. Refunds waiting for approval are never sent from here.
   */
  async runDue(): Promise<{ alerted: number; reminded: number; sent: number; polled: number; completed: number }> {
    const db = await getDataSource();
    const missed = (await db.query(`SELECT id FROM refunds WHERE alerts_sent_at IS NULL AND created_at < now() - interval '2 minutes' ORDER BY created_at LIMIT 30`)) as { id: string }[];
    let alerted = 0;
    for (const r of missed) if (await this.sendAlerts(r.id).catch((e) => { console.error("refund alert failed", e instanceof Error ? e.message : e); return false; })) alerted += 1;
    const reminded = await this.remindDue().catch((e) => { console.error("refund reminder failed", e instanceof Error ? e.message : e); return 0; });

    if (!env.paystackSecretKey) return { alerted, reminded, sent: 0, polled: 0, completed: 0 };
    const due = (await db.query(`SELECT id FROM refunds WHERE status = 'REQUESTED' AND next_attempt_at <= now() ORDER BY created_at LIMIT 30`)) as { id: string }[];
    for (const r of due) await this.process(r.id).catch((e) => console.error("refund process failed", e instanceof Error ? e.message : e));
    const processing = (await db.query(
      `SELECT id, paystack_refund_id FROM refunds WHERE status = 'PROCESSING' AND paystack_refund_id IS NOT NULL AND next_attempt_at <= now() ORDER BY created_at LIMIT 30`)) as { id: string; paystack_refund_id: string }[];
    let completed = 0;
    for (const r of processing) {
      try {
        const res = await fetchRefund(client(), r.paystack_refund_id);
        if (res.status === "processed") { await this.complete(r.id); completed += 1; }
        else if (res.status === "failed") await this.markNeedsAttention(r.id, "Paystack reported the refund as failed");
        else await db.query(`UPDATE refunds SET next_attempt_at = now() + interval '1 hour' WHERE id = $1`, [r.id]);
      } catch (e) { console.error("refund poll failed", e instanceof Error ? e.message : e); }
    }
    return { alerted, reminded, sent: due.length, polled: processing.length, completed };
  },

  /**
   * One reminder (in-app + push + e-mail) to the platform team listing open refunds that are due within a day or already late, at most
   * once a day per refund. Rows are claimed with SKIP LOCKED so two cron runs never remind twice.
   */
  async remindDue(): Promise<number> {
    const db = await getDataSource();
    let rows: { id: string; code: string; amount_pesewas: number; status: string; due_by: Date }[] = [];
    let adminIds: string[] = [];
    await db.transaction(async (m) => {
      rows = rowsOf<{ id: string; code: string; amount_pesewas: number; status: string; due_by: Date }>(await m.query(
        `WITH due AS (
           SELECT r.id FROM refunds r
            WHERE r.status IN ${OPEN} AND r.due_by IS NOT NULL AND r.due_by < now() + interval '1 day'
              AND (r.last_reminded_at IS NULL OR r.last_reminded_at < now() - interval '20 hours')
            ORDER BY r.due_by LIMIT 100 FOR UPDATE SKIP LOCKED)
         UPDATE refunds r SET last_reminded_at = now() FROM due, orders o WHERE r.id = due.id AND o.id = r.order_id
         RETURNING r.id, o.code, r.amount_pesewas, r.status, r.due_by`));
      if (!rows.length) return;
      rows.sort((a, b) => new Date(a.due_by).getTime() - new Date(b.due_by).getTime());
      const late = rows.filter((r) => new Date(r.due_by) < new Date()).length;
      const total = rows.reduce((s, r) => s + r.amount_pesewas, 0);
      adminIds = await refundAdmins(m);
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: adminIds,
        title: late ? `${late} refund${late === 1 ? " is" : "s are"} late` : `${rows.length} refund${rows.length === 1 ? "" : "s"} due soon`,
        body: `${rows.length} refund${rows.length === 1 ? "" : "s"} (${formatGhs(total)}) ${late ? `include${rows.length === 1 ? "s" : ""} ${late} past the date payers were promised` : "are due within a day"}. Oldest: order ${rows[0].code}.`,
        url: "/admin/refunds?open=true", dedupeKey: `refund-reminder:${new Date().toISOString().slice(0, 13)}`, data: { needsAttention: true, refundIds: rows.map((r) => r.id) }, push: { urgency: "high" } });
    });
    if (!rows.length) return 0;
    dispatchAfterCommit();
    const lines = rows.slice(0, 20).map((r) => `${r.code}: ${formatGhs(r.amount_pesewas)}, ${r.status.toLowerCase().replace(/_/g, " ")}, due ${formatDay(new Date(r.due_by))}`);
    await sendAll(await adminEmails(db.manager, adminIds), {
      subject: `${env.appName}: ${rows.length} refund${rows.length === 1 ? "" : "s"} due or late`, title: "Refunds waiting for the platform team",
      intro: `These refunds are due within a day or already past the date payers were promised. ${lines.join("; ")}${rows.length > 20 ? `; and ${rows.length - 20} more` : ""}.`,
      actionLabel: "Open refunds", actionUrl: `${env.frontendUrl}/admin/refunds?open=true`, footer: "You get this once a day while refunds are open.",
    });
    return rows.length;
  },

  /** Administrator: send a refund that needs attention again (for example after topping up the Paystack balance). */
  async retry(refundId: string, userId: string) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string }>(await db.query(
      `UPDATE refunds SET status = 'REQUESTED', next_attempt_at = now(), last_error = NULL WHERE id = $1 AND status IN ('NEEDS_ATTENTION','FAILED') RETURNING id`, [refundId]));
    if (!r.length) throw Errors.invalidState("Only a refund that failed or needs attention can be retried");
    await writeAuditLog({ actorUserId: userId, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_RETRIED, entityType: "refunds", entityId: refundId, summary: "Refund retried by an administrator" });
    await this.process(refundId);
    return this.get(refundId);
  },

  /** Administrator: the refund was paid back by hand outside Paystack (e.g. a MoMo transfer): record it as completed. */
  async markCompletedManually(refundId: string, userId: string, note: string) {
    const db = await getDataSource();
    const cur = rowsOf<{ id: string; status: string; paystack_refund_id: string | null; send_started_at: Date | null; reference: string; paystack_transaction_id: string | null }>(await db.query(
      `SELECT r.id, r.status, r.paystack_refund_id, r.send_started_at, p.reference, p.paystack_transaction_id FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.id = $1`, [refundId]))[0];
    if (!cur) throw Errors.notFound("Refund");
    if (!["PENDING_APPROVAL", "NEEDS_ATTENTION", "FAILED"].includes(cur.status)) throw Errors.invalidState("Only a refund that is waiting for approval, failed or needs attention can be marked as done by hand");
    const blocked = await blockedByPaystack(cur);
    if (blocked) throw Errors.invalidState(blocked);
    const r = rowsOf<{ id: string }>(await db.query(
      `UPDATE refunds SET last_error = left($2, 300), approved_by_user_id = COALESCE(approved_by_user_id, $3), approved_at = COALESCE(approved_at, now())
        WHERE id = $1 AND status IN ('PENDING_APPROVAL','NEEDS_ATTENTION','FAILED') RETURNING id`, [refundId, `Completed manually: ${note}`, userId]));
    if (!r.length) throw Errors.invalidState("Only a refund that is waiting for approval, failed or needs attention can be marked as done by hand");
    await writeAuditLog({ actorUserId: userId, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_COMPLETED, entityType: "refunds", entityId: refundId, summary: `Marked completed by hand: ${note}` });
    await this.complete(refundId);
    return this.get(refundId);
  },

  async list(q: { page: number; limit: number; skip: number; status?: string; orderId?: string; open?: boolean; overdue?: boolean; dueSoon?: boolean }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { args.push(q.status); where.push(`r.status = $${args.length}`); }
    if (q.orderId) { args.push(q.orderId); where.push(`r.order_id = $${args.length}`); }
    if (q.open || q.overdue || q.dueSoon) where.push(`r.status IN ${OPEN}`);
    if (q.overdue) where.push(`r.due_by < now()`);
    // Same rule as summary().dueSoon: not late yet, but due within the next 24 hours.
    if (q.dueSoon) where.push(`r.due_by >= now() AND r.due_by < now() + interval '1 day'`);
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM refunds r ${w}`, args))[0].n;
    const rows = rowsOf<RefundRow & { order_code: string; reference: string; vendor_name: string }>(await db.query(
      `SELECT r.*, o.code AS order_code, p.reference, v.name AS vendor_name FROM refunds r JOIN orders o ON o.id = r.order_id JOIN payments p ON p.id = r.payment_id
         JOIN vendors v ON v.id = o.vendor_id ${w}
        ORDER BY CASE r.status WHEN 'NEEDS_ATTENTION' THEN 0 WHEN 'FAILED' THEN 0 WHEN 'PENDING_APPROVAL' THEN 1 WHEN 'REQUESTED' THEN 2 WHEN 'PROCESSING' THEN 3 ELSE 4 END,
                 CASE WHEN r.status <> 'COMPLETED' THEN r.due_by END NULLS LAST, r.created_at DESC
        LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    return { items: rows.map((r) => refundDto(r)), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  /** Counts for the admin "needs attention" badge and dashboard. */
  async summary() {
    const db = await getDataSource();
    const s = rowsOf<{ pending_approval: number; needs_attention: number; in_progress: number; overdue: number; due_soon: number; attention: number; open_pesewas: string; oldest_open_at: Date | null }>(await db.query(
      `SELECT count(*) FILTER (WHERE status = 'PENDING_APPROVAL')::int AS pending_approval,
              count(*) FILTER (WHERE status IN ('NEEDS_ATTENTION','FAILED'))::int AS needs_attention,
              count(*) FILTER (WHERE status IN ('REQUESTED','PROCESSING'))::int AS in_progress,
              count(*) FILTER (WHERE due_by < now())::int AS overdue,
              count(*) FILTER (WHERE due_by >= now() AND due_by < now() + interval '1 day')::int AS due_soon,
              count(*) FILTER (WHERE status IN ('PENDING_APPROVAL','NEEDS_ATTENTION','FAILED') OR due_by < now())::int AS attention,
              COALESCE(sum(amount_pesewas), 0)::text AS open_pesewas, min(created_at) AS oldest_open_at
         FROM refunds WHERE status IN ${OPEN}`))[0];
    return {
      pendingApproval: s.pending_approval, needsAttention: s.needs_attention, inProgress: s.in_progress, overdue: s.overdue, dueSoon: s.due_soon,
      attentionTotal: s.attention, openAmountGhs: pesewasToGhs(Number(s.open_pesewas)), oldestOpenAt: s.oldest_open_at,
      workingDays: await PlatformSettingService.value("refunds.working_days"), requiresApproval: await PlatformSettingService.value("refunds.require_approval"),
    };
  },

  /** One refund with what the platform team needs to act on it: order, vendor, payer, who approved it. */
  async get(refundId: string) {
    const db = await getDataSource();
    const r = rowsOf<RefundRow & { order_code: string; reference: string; vendor_name: string; vendor_id: string; order_status: string; payment_mode: string;
      payer_kind: string; payer_name: string | null; payer_phone: string | null; payer_email: string; payment_amount: number; channel: string | null; paid_at: Date | null;
      approved_by_name: string | null }>(await db.query(
      `SELECT r.*, o.code AS order_code, o.status AS order_status, o.payment_mode, v.id AS vendor_id, v.name AS vendor_name,
              p.reference, p.payer_kind, p.payer_name, p.payer_phone, p.payer_email, p.amount_pesewas AS payment_amount, p.channel, p.paid_at,
              NULLIF(trim(COALESCE(a.first_name, '') || ' ' || COALESCE(a.last_name, '')), '') AS approved_by_name
         FROM refunds r JOIN orders o ON o.id = r.order_id JOIN vendors v ON v.id = o.vendor_id JOIN payments p ON p.id = r.payment_id
         LEFT JOIN users a ON a.id = r.approved_by_user_id WHERE r.id = $1`, [refundId]))[0];
    if (!r) throw Errors.notFound("Refund");
    return {
      ...refundDto(r), vendorId: r.vendor_id, orderStatus: r.order_status, paymentMode: r.payment_mode, approvedByName: r.approved_by_name,
      payment: { reference: r.reference, amountGhs: pesewasToGhs(r.payment_amount), channel: r.channel, paidAt: r.paid_at,
        payer: { kind: r.payer_kind, name: r.payer_name, phone: r.payer_phone, email: realEmail(r.payer_email) } },
      canApprove: r.status === "PENDING_APPROVAL", canRetry: r.status === "NEEDS_ATTENTION" || r.status === "FAILED",
      canRecordManual: ["PENDING_APPROVAL", "NEEDS_ATTENTION", "FAILED"].includes(r.status),
    };
  },

  /** Refunds of one payment, payer-safe (for the public payment status page, guests included). */
  async forPayment(paymentId: string) {
    const db = await getDataSource();
    return rowsOf<RefundRow>(await db.query(`SELECT * FROM refunds WHERE payment_id = $1 ORDER BY created_at`, [paymentId])).map((r) => refundDto(r, "customer"));
  },

  async forOrder(orderId: string, audience: "admin" | "customer" = "admin") {
    const db = await getDataSource();
    return rowsOf<RefundRow>(await db.query(`SELECT * FROM refunds WHERE order_id = $1 ORDER BY created_at`, [orderId])).map((r) => refundDto(r, audience));
  },
};

/** "Rejected by Mama's Kitchen: out of rice" -> "could not go ahead (Rejected by Mama's Kitchen: out of rice)", kept short for SMS. */
const isSupportReason = (reason: string) => reason.startsWith("Support case ");
function smsReason(reason: string): string {
  if (isSupportReason(reason)) return "was looked into after your report";
  const r = reason.length > 70 ? `${reason.slice(0, 67)}...` : reason;
  return `could not go ahead (${r.replace(/\.$/, "")})`;
}
