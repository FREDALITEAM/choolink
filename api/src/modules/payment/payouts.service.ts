import { getDataSource } from "@/database/data-source";
import { pesewasToGhs, rowsOf, num } from "@/lib/money/money";
import { addWorkingDays } from "@/lib/time/workingDays";
import { splitRefund } from "./refundDebt";
import { STUCK_AFTER_WORKING_DAYS, expectedPayoutDate, syncStatus } from "./paystackSync.service";

/**
 * Payout figures for dashboards. They are read from the copy of Paystack's own settlement list (see PaystackSyncService), never worked out
 * from our ledger: "paid out" means Paystack says the settlement succeeded. Every response says when the copy was last refreshed.
 */
const ghs = (v: unknown) => pesewasToGhs(num(v));
const SOURCE = "Paystack";

type Label = "WAITING_FOR_PAYOUT" | "PENDING_PAYOUT" | "PAID_OUT" | "PAYOUT_BLOCKED" | "PAYOUT_FAILED";
const LABEL_TEXT: Record<Label, string> = {
  WAITING_FOR_PAYOUT: "Waiting for payout", PENDING_PAYOUT: "Pending payout", PAID_OUT: "Paid out", PAYOUT_BLOCKED: "Payout blocked", PAYOUT_FAILED: "Payout failed",
};

interface SettlementDbRow {
  paystack_id: string; status: string; total_pesewas: string; deductions_pesewas: string; effective_pesewas: string; settlement_date: Date | null;
  became_success_at: Date | null; active: boolean | null; verified: boolean | null; payments_synced_at: Date | null; vendor_id?: string; vendor_name?: string; is_test?: boolean;
}

/** Is a pending settlement stuck or aimed at an account Paystack cannot pay? */
export function payoutBlock(s: { status: string; settlementDate: Date | null; active: boolean | null; verified: boolean | null }, now = new Date()): string | null {
  if (s.status === "failed") return "Paystack reports this payout as failed.";
  if (s.status !== "pending" || !s.settlementDate) return null;
  if ((s.active === false || s.verified === false) && now.getTime() - s.settlementDate.getTime() > 86_400_000) return "Your payout account is not active or not verified on Paystack. Please contact ChooLink support.";
  if (addWorkingDays(s.settlementDate, STUCK_AFTER_WORKING_DAYS) < now) return `This payout has been pending for more than ${STUCK_AFTER_WORKING_DAYS} working days. Please contact ChooLink support.`;
  return null;
}

/** Refund deductions Paystack made from one vendor settlement, and the extra Paystack fee the vendor bore (deductions beyond their own share). */
async function deductionLines(settlementIds: string[]) {
  if (!settlementIds.length) return new Map<string, { refunds: { orderCode: string; refundedGhs: string; vendorShareGhs: string; at: Date | null }[]; vendorShare: number }>();
  const db = await getDataSource();
  const rows = rowsOf<{ settlement_id: string; code: string; amount_pesewas: number; at: Date | null; amount: number; service_fee_pesewas: number; commission_pesewas: number; recovery_pesewas: number; fee_kept_pesewas: number; fully: boolean | null }>(await db.query(
    `SELECT sp.settlement_id::text, o.code, rf.amount_pesewas, COALESCE(rf.completed_at, rf.created_at) AS at, p.amount_pesewas AS amount, p.service_fee_pesewas, p.commission_pesewas, p.recovery_pesewas, rf.fee_kept_pesewas,
            rf.paystack_fully_deducted AS fully
       FROM paystack_settlement_payments sp JOIN refunds rf ON rf.payment_id = sp.payment_id AND rf.status = 'COMPLETED' JOIN payments p ON p.id = rf.payment_id JOIN orders o ON o.id = rf.order_id
      WHERE sp.settlement_id = ANY($1::bigint[])`, [settlementIds]));
  const out = new Map<string, { refunds: { orderCode: string; refundedGhs: string; vendorShareGhs: string; at: Date | null }[]; vendorShare: number }>();
  for (const r of rows) {
    const split = splitRefund(r, r.amount_pesewas, r.fee_kept_pesewas);
    const e = out.get(r.settlement_id) ?? { refunds: [], vendorShare: 0 };
    // Only refunds Paystack says it took back count toward the vendor's deduction.
    const counted = r.fully === true ? split.vendorPart : 0;
    e.vendorShare += counted;
    e.refunds.push({ orderCode: r.code, refundedGhs: pesewasToGhs(r.amount_pesewas), vendorShareGhs: pesewasToGhs(counted), at: r.at });
    out.set(r.settlement_id, e);
  }
  return out;
}

export const PayoutsService = {
  /** For GET /vendor/payouts. */
  async forVendor(vendorId: string, from: Date, to: Date) {
    const db = await getDataSource();
    const st = await syncStatus();
    const settlements = rowsOf<SettlementDbRow>(await db.query(
      `SELECT paystack_id::text, status, total_pesewas::text, deductions_pesewas::text, effective_pesewas::text, settlement_date, became_success_at,
              subaccount_active AS active, subaccount_verified AS verified, payments_synced_at
         FROM paystack_settlements WHERE vendor_id = $1 AND settlement_date >= now() - interval '120 days' ORDER BY settlement_date DESC NULLS LAST LIMIT 120`, [vendorId]));
    const lines = await deductionLines(settlements.map((s) => s.paystack_id));
    const items = settlements.map((s) => {
      const date = s.settlement_date ? new Date(s.settlement_date) : null;
      const block = payoutBlock({ status: s.status, settlementDate: date, active: s.active, verified: s.verified });
      const label: Label = s.status === "success" ? "PAID_OUT" : s.status === "failed" ? "PAYOUT_FAILED" : block ? "PAYOUT_BLOCKED" : "PENDING_PAYOUT";
      const d = lines.get(s.paystack_id);
      const deductions = num(s.deductions_pesewas);
      const extra = d && deductions > 0 ? Math.max(0, deductions - d.vendorShare) : 0;
      return { _p: { amount: num(s.effective_pesewas), deductions, extra }, item: {
        settlementId: s.paystack_id, status: label, statusLabel: LABEL_TEXT[label], amountGhs: ghs(s.effective_pesewas), salesGhs: ghs(s.total_pesewas), deductionsGhs: ghs(deductions),
        settlementDate: date, expectedDate: label === "PENDING_PAYOUT" || label === "PAYOUT_BLOCKED" ? (date ? expectedPayoutDate(date) : null) : null,
        paidOutAt: label === "PAID_OUT" ? s.became_success_at ?? date : null, blockedReason: label === "PAYOUT_BLOCKED" || label === "PAYOUT_FAILED" ? block : null,
        refundDeductions: (d?.refunds ?? []).map((r) => ({ orderCode: r.orderCode, refundedGhs: r.refundedGhs, takenFromPayoutGhs: r.vendorShareGhs, at: r.at })),
        extraPaystackFeeGhs: pesewasToGhs(extra),
        deductionNote: deductions > 0 ? (d ? (extra > 0 ? "Paystack took the refund back from this payout. The extra amount is the Paystack fee on the refunded sale, which Paystack does not return." : "Paystack took the refund back from this payout.") : "Paystack deducted this from the payout (refunds).") : null,
      } };
    });
    const inPeriod = (x: { item: { settlementDate: Date | null } }) => !!x.item.settlementDate && x.item.settlementDate >= from && x.item.settlementDate < to;
    const pendingRaw = items.filter((i) => i.item.status === "PENDING_PAYOUT" || i.item.status === "PAYOUT_BLOCKED");
    const paidRaw = items.filter((i) => i.item.status === "PAID_OUT");
    const sum = (list: typeof items, k: "amount" | "deductions" | "extra") => list.reduce((t, i) => t + i._p[k], 0);
    const pending = pendingRaw.map((i) => i.item), paid = paidRaw.map((i) => i.item);

    // "Waiting for payout": sales paid AFTER the newest settlement's cut-off. Paystack puts the sales of day D into the settlement dated D+1, so a
    // settlement dated D covers everything paid before D 00:00 (UTC, the Ghana day). This does not depend on knowing which payments are inside which
    // settlement (that list can be late or incomplete), so a sale that was already paid out can never show up here as "waiting".
    let waiting: { amountGhs: string | null; orders: number } = { amountGhs: null, orders: 0 };
    if (st.updatedAt) {
      const w = rowsOf<{ amount: string; n: number }>(await db.query(
        `SELECT COALESCE(sum(p.vendor_share_pesewas), 0)::text AS amount, count(*)::int AS n FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE o.vendor_id = $1 AND p.status = 'PAID' AND NOT p.is_duplicate AND p.subaccount_code IS NOT NULL AND p.paid_at >= COALESCE((SELECT max(date_trunc('day', s.settlement_date AT TIME ZONE 'UTC')) AT TIME ZONE 'UTC' FROM paystack_settlements s WHERE s.vendor_id = $1 AND s.status <> 'failed' AND s.settlement_date IS NOT NULL), now() - interval '72 hours')
            AND p.paid_at >= now() - interval '10 days'
            AND o.payment_status NOT IN ('REFUNDED','REFUND_PENDING')
            AND NOT EXISTS (SELECT 1 FROM paystack_settlement_payments sp WHERE sp.reference = p.reference)`, [vendorId]))[0];
      waiting = { amountGhs: ghs(w.amount), orders: w.n };
    }
    return {
      source: SOURCE, updatedAt: st.updatedAt, isStale: st.stale,
      note: "These figures are as reported by Paystack. Paystack pays on working days: sales of one day are in the next day's payout.",
      period: { from, to },
      totals: {
        paidOutGhs: pesewasToGhs(sum(paidRaw.filter(inPeriod), "amount")),
        pendingGhs: pesewasToGhs(sum(pendingRaw, "amount")),
        refundDeductionsGhs: pesewasToGhs(sum(items.filter(inPeriod), "deductions")),
        extraPaystackFeesGhs: pesewasToGhs(sum(items.filter(inPeriod), "extra")),
      },
      waitingForPayout: { statusLabel: LABEL_TEXT.WAITING_FOR_PAYOUT, ...waiting },
      pending, paidOut: paid.slice(0, 30), failed: items.filter((i) => i.item.status === "PAYOUT_FAILED").map((i) => i.item),
    };
  },

  /** Platform-wide payout totals for the admin analytics (read from the copy). */
  async platformTotals(from: Date, to: Date) {
    const db = await getDataSource();
    const r = rowsOf<{ paid: string; pending: string; deductions: string }>(await db.query(
      `SELECT COALESCE(sum(effective_pesewas) FILTER (WHERE status = 'success' AND settlement_date >= $1 AND settlement_date < $2), 0)::text AS paid,
              COALESCE(sum(effective_pesewas) FILTER (WHERE status = 'pending'), 0)::text AS pending,
              COALESCE(sum(deductions_pesewas) FILTER (WHERE settlement_date >= $1 AND settlement_date < $2), 0)::text AS deductions
         FROM paystack_settlements WHERE vendor_id IS NOT NULL`, [from, to]))[0];
    const st = await syncStatus();
    return { source: SOURCE, updatedAt: st.updatedAt, isStale: st.stale, paidOutToVendorsGhs: ghs(r.paid), pendingPayoutsToVendorsGhs: ghs(r.pending), refundDeductionsFromVendorsGhs: ghs(r.deductions) };
  },

  /** For GET /admin/payouts: what needs attention. */
  async adminOverview() {
    const db = await getDataSource();
    const st = await syncStatus();
    const rows = rowsOf<SettlementDbRow>(await db.query(
      `SELECT s.paystack_id::text, s.status, s.total_pesewas::text, s.deductions_pesewas::text, s.effective_pesewas::text, s.settlement_date, s.became_success_at,
              s.subaccount_active AS active, s.subaccount_verified AS verified, s.payments_synced_at, s.vendor_id, v.name AS vendor_name, v.is_test_vendor AS is_test
         FROM paystack_settlements s JOIN vendors v ON v.id = s.vendor_id WHERE s.status IN ('pending','failed') ORDER BY s.settlement_date NULLS LAST LIMIT 300`));
    const blocked: unknown[] = [], pending: unknown[] = [];
    for (const s of rows) {
      const date = s.settlement_date ? new Date(s.settlement_date) : null;
      const block = payoutBlock({ status: s.status, settlementDate: date, active: s.active, verified: s.verified });
      const item = { settlementId: s.paystack_id, vendorId: s.vendor_id, vendorName: s.vendor_name, isTestVendor: !!s.is_test, status: s.status, amountGhs: ghs(s.effective_pesewas), deductionsGhs: ghs(s.deductions_pesewas),
        settlementDate: date, expectedDate: date ? expectedPayoutDate(date) : null, blockedReason: block, subaccountActive: s.active, subaccountVerified: s.verified };
      (block ? blocked : pending).push(item);
    }
    const undecided = rowsOf<{ id: string; code: string; amount_pesewas: number; vendor_name: string; completed_at: Date }>(await db.query(
      `SELECT rf.id, o.code, rf.amount_pesewas, o.vendor_name, rf.completed_at FROM refunds rf JOIN orders o ON o.id = rf.order_id WHERE rf.debt_status = 'NEEDS_REVIEW' ORDER BY rf.completed_at`));
    return {
      source: SOURCE, updatedAt: st.updatedAt, isStale: st.stale, lastError: st.lastError,
      blocked, pending,
      refundsAwaitingPaystackFigures: undecided.map((u) => ({ refundId: u.id, orderCode: u.code, vendorName: u.vendor_name, amountGhs: pesewasToGhs(u.amount_pesewas), completedAt: u.completed_at })),
    };
  },
};
