import { respond } from "@/lib/http/response";
import { env } from "@/config/env";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { readText } from "@/lib/http/request";
import { PaystackSignatureError, parseAndVerifyWebhook } from "@/lib/paystack";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { getDataSource } from "@/database/data-source";
import { Validator, qs, qsBool, qsUuid } from "@/lib/validation/validator";
import type { AuthedContext, PublicContext } from "@/middleware/routes";
import { PaymentService, type PaymentRow } from "./payment.service";
import { REFUND_STATUSES, RefundService } from "./refund.service";
import { formatDay } from "@/lib/time/workingDays";

const REFERENCE_RE = /^CLP-[a-f0-9]{24}$/;
const refOf = (ctx: { params: Record<string, string> }) => {
  const r = ctx.params.reference;
  if (!r || !REFERENCE_RE.test(r)) throw Errors.badId("payment reference");
  return r;
};

const pendingStatusCache = new Map<string, { at: number; row: PaymentRow }>();

export const PaymentController = {
  /**
   * The page Paystack sends the payer back to calls this ("verify on return"), so the result shows even when the webhook is late.
   * Works without signing in (guest payers). Returns only status-level information: no names, no phone numbers.
   */
  async publicStatus(ctx: PublicContext) {
    ctx.limit(RateRules.PAYMENT_STATUS, ctx.meta.ip);
    const ref = refOf(ctx);
    const cached = pendingStatusCache.get(ref);
    let p = cached && Date.now() - cached.at < 10_000 ? cached.row : null;
    if (!p) {
      p = await PaymentService.confirm(ref);
      if (p && p.status === "PENDING") {
        if (pendingStatusCache.size >= 2000) pendingStatusCache.clear();
        pendingStatusCache.set(ref, { at: Date.now(), row: p });
      } else pendingStatusCache.delete(ref);
    }
    if (!p) throw Errors.notFound("Payment");
    const db = await getDataSource();
    const o = rowsOf<{ code: string; vendor_name: string; status: string }>(await db.query(`SELECT code, vendor_name, status FROM orders WHERE id = $1`, [p.order_id]))[0];
    // Refunds of THIS payment only (never another payer's), with no internal fields: safe for guests holding the reference.
    const refunds = p.status === "PAID" ? await RefundService.forPayment(p.id) : [];
    const open = refunds.find((r) => r.status !== "COMPLETED");
    const done = refunds.length > 0 && !open;
    const by = open?.dueBy ? ` by ${formatDay(new Date(open.dueBy))}` : "";
    return respond.ok({
      reference: p.reference, status: p.status, amountGhs: pesewasToGhs(p.amount_pesewas), orderAmountGhs: pesewasToGhs(p.amount_pesewas - p.service_fee_pesewas),
      serviceFeeGhs: pesewasToGhs(p.service_fee_pesewas), paidAt: p.paid_at, payerKind: p.payer_kind,
      refundedAsDuplicate: p.is_duplicate, orderCode: o?.code ?? null, vendorName: o?.vendor_name ?? null, orderStatus: o?.status ?? null, refunds,
      message: p.status === "PAID"
        ? open ? `${p.is_duplicate ? "This meal had already been paid for. " : o?.status === "COMPLETED" ? "We looked into the problem you reported. " : "This order did not go ahead. "}The ChooLink team will refund your money to the account you paid with${by}.`
          : done ? "Your payment has been refunded to the account you paid with." : "Payment confirmed. Thank you!"
        : p.status === "PENDING" ? "Confirming your payment..." : "The payment did not go through. Nothing was charged.",
    });
  },

  /**
   * Paystack calls this. The signature is checked on the RAW body first. A temporary problem returns an error so Paystack retries; a
   * reference we do not know (another app on the same Paystack account) is ignored.
   */
  async paystackWebhook(ctx: PublicContext) {
    if (!env.paystackSecretKey) throw appError(ErrorCodes.PAYMENTS_UNAVAILABLE, "Payments are not configured", 503, "payments_unavailable");
    ctx.limit(RateRules.WEBHOOK, ctx.meta.ip ?? "unknown");
    const raw = await readText(ctx.req, 64 * 1024);
    let event;
    try {
      event = parseAndVerifyWebhook<Record<string, unknown>>(raw, ctx.req.headers.get("x-paystack-signature"), env.paystackSecretKey);
    } catch (err) {
      if (err instanceof PaystackSignatureError) throw Errors.unauthorized("Invalid signature");
      throw Errors.invalidInput("Invalid webhook payload");
    }
    if (event.event === "charge.success" && typeof event.data?.reference === "string" && REFERENCE_RE.test(event.data.reference)) {
      await PaymentService.confirm(event.data.reference);
    } else if (typeof event.event === "string" && event.event.startsWith("refund.") && event.data && typeof event.data === "object") {
      await RefundService.onWebhook(event.event, event.data ?? {});
    }
    return respond.ok(undefined, "Received");
  },

  /* ───── administrator ───── */
  async adminPayments(ctx: AuthedContext) {
    const status = qs(ctx.query, "status", 12);
    const { items, meta } = await PaymentService.listForAdmin({ ...paginationFrom(ctx.query), status: status && ["PENDING", "PAID", "FAILED", "ABANDONED"].includes(status) ? status : undefined,
      needsReview: qsBool(ctx.query, "needsReview"), vendorId: qsUuid(ctx.query, "vendorId"), orderId: qsUuid(ctx.query, "orderId") });
    return respond.list(items, meta);
  },
  async adminVerify(ctx: AuthedContext) {
    const p = await PaymentService.confirm(refOf(ctx));
    if (!p) throw Errors.notFound("Payment");
    return respond.ok({ reference: p.reference, status: p.status, isDuplicate: p.is_duplicate, needsReview: p.needs_review });
  },
  async adminClearReview(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const note = v.string("note", { required: true, min: 5, max: 300, format: "sentence" });
    v.done();
    await PaymentService.clearReview(refOf(ctx), note);
    return respond.ok(undefined, "Marked as reviewed");
  },
  async adminRefunds(ctx: AuthedContext) {
    const status = qs(ctx.query, "status", 20)?.toUpperCase();
    const { items, meta } = await RefundService.list({ ...paginationFrom(ctx.query), status: status && (REFUND_STATUSES as string[]).includes(status) ? status : undefined,
      orderId: qsUuid(ctx.query, "orderId"), open: qsBool(ctx.query, "open") === true, overdue: qsBool(ctx.query, "overdue") === true, dueSoon: qsBool(ctx.query, "dueSoon") === true });
    return respond.list(items, meta);
  },
  async adminRefundSummary(_ctx: AuthedContext) {
    return respond.ok(await RefundService.summary());
  },
  async adminRefund(ctx: AuthedContext) {
    return respond.ok(await RefundService.get(ctx.id()));
  },
  async adminApproveRefund(ctx: AuthedContext) {
    ctx.limit(RateRules.REFUND_ACTION);
    const refund = await RefundService.approve(ctx.id(), ctx.actor.userId);
    return respond.ok(refund, env.paystackSecretKey ? "Refund approved and sent to Paystack" : "Refund approved (Paystack is not configured, so it was not sent)");
  },
  async adminRetryRefund(ctx: AuthedContext) {
    ctx.limit(RateRules.REFUND_ACTION);
    return respond.ok(await RefundService.retry(ctx.id(), ctx.actor.userId), "Refund sent again");
  },
  async adminRefundDoneManually(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const note = v.string("note", { required: true, min: 10, max: 250, format: "sentence" });
    v.done();
    ctx.limit(RateRules.REFUND_ACTION);
    return respond.ok(await RefundService.markCompletedManually(ctx.id(), ctx.actor.userId, note), "Refund recorded as completed");
  },
};
