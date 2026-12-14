import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { formatGhs, pesewasToGhs, rowsOf } from "@/lib/money/money";
import { PaystackApiError, PaystackClient, initializeTransaction, verifyTransaction } from "@/lib/paystack";
import { adminIdsWith, dispatchAfterCommit, notify, topicFor, vendorMemberIds } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import { generatePaymentReference } from "@/utils/helpers/codes";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { assertOrderable, priceCart } from "@/modules/order/pricing";
import { computeServiceFee } from "./serviceFee";
import { addEvent, loadOrder, transition, type OrderRow } from "@/modules/order/order.shared";
import { RefundService } from "./refund.service";
import { VendorService } from "@/modules/vendor/vendor.service";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";

export type PayerKind = "CUSTOMER" | "PAY_FOR_ME" | "COMMUNITY";
export interface PaymentRow {
  id: string; reference: string; order_id: string; status: "PENDING" | "PAID" | "FAILED" | "ABANDONED"; payer_kind: PayerKind; payer_user_id: string | null;
  payer_name: string | null; payer_email: string; payer_phone: string | null; payment_request_id: string | null; community_request_id: string | null;
  /** amount_pesewas is what Paystack charges the payer: the order total plus service_fee_pesewas (0 when ChooLink pays the Paystack fee). */
  amount_pesewas: number; service_fee_pesewas: number; service_fee_bps: number;
  commission_pesewas: number; recovery_pesewas: number; transaction_charge_pesewas: number; vendor_share_pesewas: number; subaccount_code: string;
  authorization_url: string | null; paystack_transaction_id: string | null; channel: string | null; fees_pesewas: number | null; paid_at: Date | null;
  failure_reason: string | null; is_duplicate: boolean; needs_review: boolean; review_note: string | null; created_at: Date;
}

/** ip: the payer's address (from the signed BFF header), used to stop one visitor holding several community requests at once. */
export interface Payer { kind: PayerKind; userId: string | null; name: string | null; email: string | null; phone: string | null; ip?: string | null }

export const paymentsAvailable = () => env.paystackSecretKey.length > 0;
const client = () => new PaystackClient({ secretKey: env.paystackSecretKey, baseUrl: env.paystackBaseUrl });
export function assertPaymentsAvailable() {
  if (!paymentsAvailable()) throw appError(ErrorCodes.PAYMENTS_UNAVAILABLE, "Online payment is not switched on yet. Please try again later.", 503, "payments_unavailable");
}

/**
 * Payment as shown to the payer / customer. Split details stay internal.
 * amountGhs is what the payer is (or was) charged in total; orderAmountGhs + serviceFeeGhs add up to it.
 */
export function paymentDto(p: PaymentRow) {
  return {
    reference: p.reference, status: p.status, amountGhs: pesewasToGhs(p.amount_pesewas), orderAmountGhs: pesewasToGhs(p.amount_pesewas - p.service_fee_pesewas),
    serviceFeeGhs: pesewasToGhs(p.service_fee_pesewas), channel: p.channel, paidAt: p.paid_at, createdAt: p.created_at,
    authorizationUrl: p.status === "PENDING" ? p.authorization_url : null, failureReason: p.failure_reason, refundedAsDuplicate: p.is_duplicate,
  };
}
/** Administrator view: everything, including the split and review flags. */
export function adminPaymentDto(p: PaymentRow & { order_code?: string; vendor_name?: string }) {
  return {
    ...paymentDto(p), id: p.id, orderId: p.order_id, orderCode: p.order_code ?? null, vendorName: p.vendor_name ?? null, payerKind: p.payer_kind,
    payerName: p.payer_name, payerPhone: p.payer_phone, payerEmail: p.payer_email,
    commissionGhs: pesewasToGhs(p.commission_pesewas), serviceFeePercent: p.service_fee_bps > 0 ? p.service_fee_bps / 100 : null, recoveryGhs: pesewasToGhs(p.recovery_pesewas), vendorShareGhs: pesewasToGhs(p.vendor_share_pesewas),
    feesGhs: p.fees_pesewas === null ? null : pesewasToGhs(p.fees_pesewas), subaccountCode: p.subaccount_code, isDuplicate: p.is_duplicate,
    needsReview: p.needs_review, reviewNote: p.review_note,
  };
}

export async function loadPaymentByReference(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, reference: string, lock = false): Promise<PaymentRow | null> {
  return rowsOf<PaymentRow>(await m.query(`SELECT * FROM payments WHERE reference = $1 ${lock ? "FOR UPDATE" : ""}`, [reference]))[0] ?? null;
}

/**
 * Money a vendor still owes back (vendor share of refunds that Paystack had already settled to them), minus what was taken back from
 * later payments, repaid by hand, or is reserved by payments still waiting to be paid. The vendor row must be locked by the caller.
 */
export async function outstandingRecovery(m: EntityManager, vendorId: string): Promise<number> {
  const r = rowsOf<{ due: string }>(await m.query(
    `SELECT (COALESCE((SELECT sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END)
                         FROM ledger_entries WHERE vendor_id = $1 AND entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED')), 0)
           - COALESCE((SELECT sum(recovery_pesewas) FROM payments p JOIN orders o ON o.id = p.order_id
                        WHERE o.vendor_id = $1 AND p.status = 'PENDING' AND p.created_at > now() - interval '48 hours'), 0))::text AS due`, [vendorId]))[0];
  return Math.max(0, Number(r?.due ?? 0));
}

/** Paystack wants an email on every payment; guests without one get an address on ChooLink's guest domain. */
const payerEmail = (p: Payer, reference: string) => p.email ?? `pay+${reference.toLowerCase()}@${env.paymentGuestEmailDomain}`;

export const PaymentService = {
  /**
   * Opens a Paystack payment page for an order. Used by the customer (own order), by a Pay for Me payer and by a community contributor.
   *  - The order must still be waiting for payment and not past its payment deadline.
   *  - Availability is checked AGAIN now (store open, meals and extras available): a request shared an hour ago may no longer be payable.
   *  - A payment page opened in the last 30 minutes for the same order and payer kind is reused, so a double tap never creates two.
   *  - The split is fixed here: transaction_charge (ChooLink) = commission + recovery + service fee; the vendor's subaccount gets the rest.
   *  - When the setting payments.paystack_fee_payer is CUSTOMER, the payer is charged the order total plus a service fee (a percentage of
   *    the order total). The fee goes to ChooLink in full, so the vendor's share is the same as when ChooLink pays. It is read inside this
   *    transaction (never from the cache) and stored on the payment, so what is verified later is exactly what the payer was shown.
   * `inTx` lets community contributions create their contribution row in the same transaction.
   */
  async start(orderId: string, payer: Payer, opts: { paymentRequestId?: string; communityRequestId?: string; inTx?: (m: EntityManager, paymentId: string) => Promise<void> } = {}) {
    assertPaymentsAvailable();
    const db = await getDataSource();
    const created = await db.transaction(async (m) => {
      const order = await loadOrder(m, orderId, true);
      if (order.status !== "AWAITING_PAYMENT") throw notPayable(order.payment_status === "PAID" ? "This order has already been paid." : `This order is ${order.status.toLowerCase().replace(/_/g, " ")} and can no longer be paid.`);
      if (order.payment_expires_at && new Date(order.payment_expires_at) <= new Date()) throw notPayable("The time to pay for this order has run out.");

      // Reopen a payment page only for the SAME payer: the same account, or (guests) the same phone number. Never another guest's page,
      // or the payment would be recorded under their name and phone. A community page is reused only while it still holds the request.
      const reusable = rowsOf<PaymentRow>(await m.query(
        `SELECT p.* FROM payments p WHERE p.order_id = $1 AND p.status = 'PENDING' AND p.payer_kind = $2 AND p.authorization_url IS NOT NULL
            AND p.created_at > now() - interval '30 minutes'
            AND (($3::uuid IS NOT NULL AND p.payer_user_id = $3::uuid)
                 OR ($3::uuid IS NULL AND p.payer_user_id IS NULL AND $4::varchar IS NOT NULL AND p.payer_phone = $4::varchar))
            AND ($2 <> 'COMMUNITY' OR EXISTS (SELECT 1 FROM community_requests cr WHERE cr.reserved_payment_id = p.id AND cr.reserved_until > now()))
          ORDER BY p.created_at DESC LIMIT 1`,
        [orderId, payer.kind, payer.userId, payer.phone]))[0];
      if (reusable) return { existing: reusable };

      // Re-check availability against today's menu for the meals and extras in the snapshot (prices stay as snapshotted).
      const cart = await snapshotCart(m, order);
      const priced = await priceCart(m, cart);
      assertOrderable(priced);

      const vendor = rowsOf<{ paystack_subaccount_code: string | null; payout_status: string }>(await m.query(`SELECT paystack_subaccount_code, payout_status FROM vendors WHERE id = $1 FOR UPDATE`, [order.vendor_id]))[0];
      if (!vendor.paystack_subaccount_code || vendor.payout_status !== "ACTIVE") throw notPayable(`${order.vendor_name} cannot receive payments right now.`);
      const orderAmount = order.total_pesewas;
      const commission = order.commission_pesewas;
      const fee = await computeServiceFee(orderAmount, m);
      const amount = orderAmount + fee.feePesewas; // what Paystack will charge the payer
      const recovery = Math.min(await outstandingRecovery(m, order.vendor_id), orderAmount - commission);
      const charge = commission + recovery + fee.feePesewas;
      const reference = generatePaymentReference();
      const p = rowsOf<PaymentRow>(await m.query(
        `INSERT INTO payments (reference, order_id, payer_kind, payer_user_id, payer_name, payer_email, payer_phone, payment_request_id, community_request_id,
                               amount_pesewas, commission_pesewas, recovery_pesewas, transaction_charge_pesewas, vendor_share_pesewas, subaccount_code, payer_ip,
                               service_fee_pesewas, service_fee_bps)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
        [reference, orderId, payer.kind, payer.userId, payer.name, payerEmail(payer, reference), payer.phone, opts.paymentRequestId ?? null, opts.communityRequestId ?? null,
         amount, commission, recovery, charge, amount - charge, vendor.paystack_subaccount_code, payer.ip && payer.ip !== "unknown" ? payer.ip.slice(0, 64) : null,
         fee.feePesewas, fee.rateBps]))[0];
      if (opts.inTx) await opts.inTx(m, p.id);
      await writeAuditLog({ actorUserId: payer.userId, vendorId: order.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.PAYMENT_STARTED, entityType: "payments", entityId: p.id,
        summary: `Payment started for order ${order.code} (${formatGhs(amount)})`, newValues: { reference, payerKind: payer.kind, amount, orderAmount, serviceFee: fee.feePesewas, serviceFeeBps: fee.rateBps, commission, recovery } }, m);
      return { created: p, order };
    });
    if ("existing" in created && created.existing) return paymentDto(created.existing);
    const p = created.created!;
    try {
      const init = await initializeTransaction(client(), {
        amount: p.amount_pesewas, email: p.payer_email, currency: "GHS", reference: p.reference,
        callback_url: `${env.frontendUrl}/payment/result?reference=${encodeURIComponent(p.reference)}`,
        channels: ["mobile_money", "card", "bank_transfer"],
        // A vendor share of 0 (everything goes to recovering an earlier refund) is not a split.
        ...(p.vendor_share_pesewas > 0 ? { subaccount: p.subaccount_code, transaction_charge: p.transaction_charge_pesewas, bearer: "account" as const } : {}),
        metadata: { orderId: p.order_id, orderCode: created.order!.code, payerKind: p.payer_kind, app: env.appName }, // informational only
      });
      await db.query(`UPDATE payments SET authorization_url = $2, access_code = $3 WHERE id = $1`, [p.id, init.authorization_url, init.access_code]);
      return paymentDto({ ...p, authorization_url: init.authorization_url });
    } catch (err) {
      await db.query(`UPDATE payments SET status = 'FAILED', failure_reason = 'Could not start the payment' WHERE id = $1 AND status = 'PENDING'`, [p.id]);
      console.error("Paystack initialize failed", err instanceof Error ? err.message : err);
      throw appError(ErrorCodes.PAYMENTS_UNAVAILABLE, "We could not reach the payment provider. Please try again in a moment.", 502, "payment_provider_error");
    }
  },

  /**
   * Checks a payment with Paystack and, if it succeeded for exactly the amount we asked for, applies it ONCE.
   * Called by the webhook, by "verify on return" (the page the payer lands on) and by the reconcile job; all three can run at the same
   * time for the same payment. Throws only for temporary problems (so the webhook is retried).
   */
  async confirm(reference: string): Promise<PaymentRow | null> {
    const db = await getDataSource();
    let row = await loadPaymentByReference(db, reference);
    if (!row) return null;
    if (row.status === "PAID") return row;
    assertPaymentsAvailable();

    let txn;
    try {
      txn = await verifyTransaction(client(), reference);
    } catch (err) {
      if (err instanceof PaystackApiError && err.statusCode === 404) return row; // the payer has not paid yet
      throw err;
    }
    if (txn.status !== "success") {
      if (row.status === "PENDING" && (txn.status === "failed" || txn.status === "reversed")) {
        await db.transaction(async (m) => {
          await m.query(`UPDATE payments SET status = 'FAILED', failure_reason = $2 WHERE id = $1 AND status = 'PENDING'`, [row!.id, `Payment ${txn.status}`]);
          await releaseCommunityReservation(m, row!.id);
          await writeAuditLog({ category: AuditCategory.PAYMENT, action: AuditAction.PAYMENT_FAILED, entityType: "payments", entityId: row!.id, summary: `Payment ${txn.status}`, newValues: { reference } }, m);
        });
      } else if (row.status === "PENDING" && txn.status === "abandoned") {
        await db.query(`UPDATE payments SET failure_reason = 'Payment page closed before paying' WHERE id = $1 AND status = 'PENDING'`, [row.id]);
      }
      return loadPaymentByReference(db, reference);
    }

    // Paystack says it succeeded. Only trust it for the exact amount and currency we asked for.
    if (txn.amount !== row.amount_pesewas || txn.currency !== "GHS") {
      await db.transaction(async (m) => {
        await m.query(`UPDATE payments SET status = 'FAILED', needs_review = true, review_note = $2, failure_reason = 'Amount did not match' WHERE id = $1 AND status <> 'PAID'`,
          [row!.id, `Expected ${row!.amount_pesewas} GHS pesewas, Paystack reported ${txn.amount} ${txn.currency}. Nothing was applied: check it in the Paystack dashboard and refund it there.`]);
        await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.PAYMENTS_MANAGE]), title: "A payment needs review",
          body: `Payment ${reference} succeeded at Paystack for a different amount than expected. Nothing was applied; it must be refunded from the Paystack dashboard.`,
          url: "/admin/payments?needsReview=true", dedupeKey: `pay-mismatch:${row!.id}`, data: { needsAttention: true }, push: { urgency: "high" } });
      });
      dispatchAfterCommit();
      await RefundService.emailAdmins({ subject: `${env.appName}: payment ${reference} needs a manual refund`, title: "A payment needs review",
        intro: `Payment ${reference} succeeded at Paystack for ${txn.amount} pesewas (${txn.currency}), but ChooLink expected ${row.amount_pesewas} GHS pesewas. Nothing was applied to the order. Refund it from the Paystack dashboard, then mark the payment as reviewed.`,
        actionLabel: "Open payments to review", actionUrl: `${env.frontendUrl}/admin/payments?needsReview=true` });
      return loadPaymentByReference(db, reference);
    }

    const fees = typeof txn.fees === "number" ? txn.fees : null;
    const outcome = await db.transaction((m) => applyPaid(m, reference, { id: txn.id, channel: txn.channel, paidAt: txn.paid_at, fees }));
    dispatchAfterCommit();
    if (outcome.refundId) await RefundService.afterCreate(outcome.refundId);
    row = await loadPaymentByReference(db, reference);
    return row;
  },

  /** Safety net for missed webhooks: re-checks payments still pending after a few minutes; gives up after 48 hours. */
  async reconcilePending(): Promise<{ checked: number; paid: number; abandoned: number; errors: number }> {
    if (!paymentsAvailable()) return { checked: 0, paid: 0, abandoned: 0, errors: 0 };
    const db = await getDataSource();
    const refs = (await db.query(
      `SELECT reference FROM payments WHERE status = 'PENDING' AND authorization_url IS NOT NULL AND created_at < now() - interval '3 minutes'
          AND created_at > now() - interval '48 hours' ORDER BY created_at LIMIT 50`)) as { reference: string }[];
    let paid = 0, errors = 0;
    for (const { reference } of refs) {
      try { if ((await PaymentService.confirm(reference))?.status === "PAID") paid += 1; } catch (err) { errors += 1; console.error("reconcile failed", reference, err instanceof Error ? err.message : err); }
    }
    const abandoned = rowsOf<{ id: string }>(await db.query(`UPDATE payments SET status = 'ABANDONED' WHERE status = 'PENDING' AND created_at < now() - interval '48 hours' RETURNING id`));
    return { checked: refs.length, paid, abandoned: abandoned.length, errors };
  },

  async listForAdmin(q: { page: number; limit: number; skip: number; status?: string; needsReview?: boolean; vendorId?: string; orderId?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { args.push(q.status); where.push(`p.status = $${args.length}`); }
    if (q.needsReview) where.push(`p.needs_review`);
    if (q.vendorId) { args.push(q.vendorId); where.push(`o.vendor_id = $${args.length}`); }
    if (q.orderId) { args.push(q.orderId); where.push(`p.order_id = $${args.length}`); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM payments p JOIN orders o ON o.id = p.order_id ${w}`, args))[0].n;
    const rows = rowsOf<PaymentRow & { order_code: string; vendor_name: string }>(await db.query(
      `SELECT p.*, o.code AS order_code, o.vendor_name FROM payments p JOIN orders o ON o.id = p.order_id ${w} ORDER BY p.created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, q.limit, q.skip]));
    return { items: rows.map(adminPaymentDto), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async clearReview(reference: string, note: string) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string }>(await db.query(`UPDATE payments SET needs_review = false, review_note = left(COALESCE(review_note || ' | ', '') || $2, 500) WHERE reference = $1 RETURNING id`, [reference, `Reviewed: ${note}`]));
    if (!r.length) throw Errors.notFound("Payment");
  },
};

const notPayable = (message: string) => appError(ErrorCodes.ORDER_NOT_PAYABLE, message, 409, "order_not_payable");

/** Rebuilds the cart of an order from its snapshot (meal, extra and chosen price option ids), to re-check availability before payment. */
export async function snapshotCart(m: EntityManager, order: OrderRow) {
  const items = (await m.query(`SELECT id, meal_id, quantity FROM order_items WHERE order_id = $1 ORDER BY sort_order`, [order.id])) as { id: string; meal_id: string; quantity: number }[];
  const extras = (await m.query(`SELECT e.order_item_id, e.extra_id, e.option_id, e.quantity FROM order_item_extras e JOIN order_items i ON i.id = e.order_item_id WHERE i.order_id = $1`, [order.id])) as { order_item_id: string; extra_id: string; option_id: string | null; quantity: number }[];
  return {
    items: items.map((i) => ({ mealId: i.meal_id, quantity: i.quantity, extras: extras.filter((e) => e.order_item_id === i.id).map((e) => ({ extraId: e.extra_id, optionId: e.option_id, quantity: e.quantity })) })),
    fulfilment: order.fulfilment, deliveryZoneId: order.delivery_zone_id,
  };
}

/** A failed or abandoned community payment frees the request for someone else straight away. */
async function releaseCommunityReservation(m: EntityManager, paymentId: string) {
  await m.query(`UPDATE community_requests SET reserved_until = NULL, reserved_payment_id = NULL WHERE reserved_payment_id = $1`, [paymentId]);
  await m.query(`UPDATE contributions SET status = 'FAILED' WHERE payment_id = $1 AND status = 'PENDING'`, [paymentId]);
}

async function ledger(m: EntityManager, type: string, vendorId: string, orderId: string, paymentId: string, amount: number, note?: string) {
  if (amount <= 0 && type !== "CUSTOMER_PAYMENT") return;
  await m.query(
    `INSERT INTO ledger_entries (entry_type, vendor_id, order_id, payment_id, amount_pesewas, note) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING`, [type, vendorId, orderId, paymentId, amount, note ?? null]);
}

/**
 * The single place where a confirmed payment changes anything. One transaction; calling it again for the same payment does nothing.
 * If the order was already paid (two people paid the same Pay for Me link) or can no longer be served (expired / cancelled while the
 * payer was on the payment page), the money is recorded and refunded automatically.
 */
async function applyPaid(m: EntityManager, reference: string, t: { id: number; channel: string; paidAt: string | null; fees: number | null }): Promise<{ applied: boolean; refundId?: string }> {
  const p = await loadPaymentByReference(m, reference, true);
  if (!p || p.status === "PAID") return { applied: false };
  const order = await loadOrder(m, p.order_id, true);
  const alreadyPaid = rowsOf(await m.query(`SELECT 1 FROM payments WHERE order_id = $1 AND status = 'PAID' AND NOT is_duplicate`, [order.id])).length > 0;
  // A payment page opened before the customer changed the order carries the old price: it must never pay for the new order.
  // (the service fee is not part of the order price: compare what the payer paid for the order itself)
  const superseded = !alreadyPaid && order.status === "AWAITING_PAYMENT" && p.amount_pesewas - p.service_fee_pesewas !== order.total_pesewas;
  const duplicate = alreadyPaid || order.status !== "AWAITING_PAYMENT" || superseded;

  await m.query(
    `UPDATE payments SET status = 'PAID', paid_at = COALESCE($2::timestamptz, now()), channel = $3, paystack_transaction_id = $4, fees_pesewas = $5,
            is_duplicate = $6, needs_review = $6, review_note = CASE WHEN $6 THEN $7 ELSE review_note END, failure_reason = NULL WHERE id = $1`,
    [p.id, t.paidAt, t.channel, t.id, t.fees, duplicate, duplicate ? (superseded ? "The order was changed before this payment arrived (old amount); refunded automatically."
      : `Order was already ${alreadyPaid ? "paid" : order.status.toLowerCase()} when this payment arrived; refunded automatically.`) : null]);

  // What Paystack actually did with the money, whatever happens next.
  await ledger(m, "CUSTOMER_PAYMENT", order.vendor_id, order.id, p.id, p.amount_pesewas);
  await ledger(m, "PLATFORM_COMMISSION", order.vendor_id, order.id, p.id, p.commission_pesewas);
  await ledger(m, "SERVICE_FEE", order.vendor_id, order.id, p.id, p.service_fee_pesewas, "Paystack fee paid by the customer on top of the order total");
  await ledger(m, "RECOVERY_DEDUCTED", order.vendor_id, order.id, p.id, p.recovery_pesewas, "Taken back from this payment for an earlier refund");
  if (p.recovery_pesewas > 0) await VendorDebtService.onReduced(m, order.vendor_id, `${formatGhs(p.recovery_pesewas)} taken from payment for ${order.code}`);
  await ledger(m, "VENDOR_SHARE", order.vendor_id, order.id, p.id, p.vendor_share_pesewas);
  if (t.fees) await ledger(m, "PROVIDER_FEE", order.vendor_id, order.id, p.id, t.fees);

  if (duplicate) {
    const refund = await RefundService.create(m, { order, payment: { ...p, status: "PAID" }, amount: p.amount_pesewas, initiatedBy: "SYSTEM", userId: null,
      reason: alreadyPaid ? "This meal had already been paid for by someone else"
        : superseded ? "The order was changed after this payment page was opened, so the amount no longer matched"
        : `The order was ${order.status.toLowerCase().replace(/_/g, " ")} before the payment arrived`, markOrder: false });
    await writeAuditLog({ vendorId: order.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.PAYMENT_DUPLICATE, entityType: "payments", entityId: p.id, summary: `Extra payment for ${order.code} refunded`, newValues: { reference } }, m);
    await m.query(`UPDATE contributions SET status = 'REFUNDED' WHERE payment_id = $1`, [p.id]);
    await m.query(`UPDATE community_requests SET reserved_until = NULL, reserved_payment_id = NULL WHERE reserved_payment_id = $1`, [p.id]);
    // RefundService.create told the payer (in-app, SMS, and e-mail after commit) and alerted the platform team.
    return { applied: true, refundId: refund.id };
  }

  const minutes = await PlatformSettingService.value("orders.acceptance_minutes", m);
  await transition(m, order, "AWAITING_ACCEPTANCE", p.payer_kind === "CUSTOMER" ? "CUSTOMER" : "PAYER", p.payer_user_id,
    p.payer_kind === "CUSTOMER" ? "Paid" : `Paid by ${p.payer_name ?? "someone"}`,
    { payment_status: "PAID", accept_by: new Date(Date.now() + minutes * 60_000), payment_expires_at: null });

  if (p.payment_request_id) await m.query(`UPDATE payment_requests SET status = 'PAID', paid_at = now(), payer_name = $2 WHERE id = $1`, [p.payment_request_id, p.payer_name]);
  if (p.community_request_id) {
    await m.query(`UPDATE contributions SET status = 'PAID', paid_at = now() WHERE payment_id = $1`, [p.id]);
    await m.query(`UPDATE community_requests SET status = 'FUNDED', funded_pesewas = target_pesewas, funded_at = now(), reserved_until = NULL, reserved_payment_id = NULL WHERE id = $1`, [p.community_request_id]);
  }
  await writeAuditLog({ vendorId: order.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.PAYMENT_CONFIRMED, entityType: "payments", entityId: p.id,
    summary: `Order ${order.code} paid (${formatGhs(p.amount_pesewas)})`, newValues: { reference, channel: t.channel } }, m);

  // The vendor must act within the acceptance window: in-app + high-priority push + SMS to the business phone.
  // SMS only when ChooLink, this store's owner and the administrators all allow it; in-app + push always go out.
  const vendorPhone = await VendorService.newOrderSmsPhone(m, order.vendor_id);
  await notify(m, {
    type: NotificationType.VENDOR_NEW_ORDER, userIds: await vendorMemberIds(m, order.vendor_id), vendorId: order.vendor_id,
    title: `New order ${order.code} · ${formatGhs(order.total_pesewas)}`,
    body: `${order.fulfilment === "DELIVERY" ? `Delivery to ${order.delivery_area}` : "Pickup"}. Accept it within ${minutes} minutes or it is refunded.`,
    url: `/vendor/orders/${order.id}`, dedupeKey: `vendor-new-order:${order.id}`, push: { urgency: "high", ttlSeconds: minutes * 60, topic: topicFor("o", order.id) },
    sms: vendorPhone ? { to: [vendorPhone], orderId: order.id, body: `ChooLink: new paid order ${order.code} (${formatGhs(order.total_pesewas)}). Accept it in the app within ${minutes} min or it will be refunded.` } : undefined,
    data: { orderId: order.id, orderCode: order.code, totalGhs: pesewasToGhs(order.total_pesewas), fulfilment: order.fulfilment, acceptBy: new Date(Date.now() + minutes * 60_000), sound: "new-order" },
  });
  const paidBySomeoneElse = p.payer_kind !== "CUSTOMER";
  await notify(m, {
    type: paidBySomeoneElse ? (p.payer_kind === "COMMUNITY" ? NotificationType.COMMUNITY_FUNDED : NotificationType.PAY_FOR_ME_PAID) : NotificationType.ORDER_PAID,
    userIds: [order.customer_user_id],
    title: paidBySomeoneElse ? "Your meal is covered!" : "Payment received",
    body: paidBySomeoneElse
      ? `${p.payer_kind === "COMMUNITY" ? "Someone from the community" : (p.payer_name ?? "Someone")} paid for order ${order.code}. Enjoy your chop! Waiting for ${order.vendor_name} to accept.`
      : `Order ${order.code} is paid. Waiting for ${order.vendor_name} to accept.`,
    url: `/orders/${order.id}`, dedupeKey: `order-paid:${order.id}`, push: { urgency: "normal", topic: topicFor("o", order.id) },
    sms: paidBySomeoneElse ? { to: [order.recipient_phone], orderId: order.id, body: `ChooLink: your meal (order ${order.code}) has been paid for. Enjoy your chop!` } : undefined,
  });
  await addEvent(m, order.id, "VENDOR_NOTIFIED", "SYSTEM", null);
  return { applied: true };
}
