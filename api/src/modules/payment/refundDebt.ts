import { proportional } from "@/lib/money/money";
import type { RefundDeduction } from "@/lib/paystack";

/**
 * Who bears a refund, in pesewas. Pure functions (no database), so the money rules can be tested one by one.
 *
 * A refund hands back what the payer was charged. Of it:
 *  - feePart         the customer-paid Paystack fee: ChooLink's alone, never the vendor's
 *  - commissionPart  ChooLink's commission on the goods
 *  - recoveryPart    money taken from this payment to repay an EARLIER debt of the vendor
 *  - vendorPart      the vendor's own share of the goods
 */
export interface RefundSplit { feePart: number; goodsPart: number; commissionPart: number; recoveryPart: number; vendorPart: number }
export interface PaymentSplit { amount_pesewas: number; service_fee_pesewas: number; commission_pesewas: number; recovery_pesewas: number }

/**
 * feeKept: part of the customer-paid fee ChooLink keeps on purpose (the refund-fee setting). When set, the goods are refunded in full and
 * the fee given back is what remains of the fee; otherwise a partial refund is shared pro rata between goods and fee.
 */
export function splitRefund(p: PaymentSplit, refundAmount: number, feeKept = 0): RefundSplit {
  const goodsTotal = p.amount_pesewas - p.service_fee_pesewas;
  const feePart = feeKept > 0 ? Math.max(0, Math.min(p.service_fee_pesewas, p.service_fee_pesewas - feeKept)) : proportional(p.service_fee_pesewas, refundAmount, p.amount_pesewas);
  const goodsPart = refundAmount - feePart;
  const commissionPart = proportional(p.commission_pesewas, goodsPart, goodsTotal);
  const recoveryPart = proportional(p.recovery_pesewas, goodsPart, goodsTotal);
  const vendorPart = Math.max(0, goodsPart - commissionPart - recoveryPart);
  return { feePart, goodsPart, commissionPart, recoveryPart, vendorPart };
}

export type DebtStatus = "NONE" | "CHARGED" | "NEEDS_REVIEW";
export interface DebtDecision {
  status: DebtStatus;
  /** Booked as VENDOR_RECOVERY_DUE now. */
  debtNow: number;
  /** The part of the debt that is not decided yet (Paystack's figures missing); 0 unless status is NEEDS_REVIEW. */
  undecided: number;
  note: string;
}

/**
 * The debt rule (Paystack takes a refund out of the NEXT payouts itself, so a vendor owes only what Paystack could not take):
 *  - recoveryPart is always owed again: that money repaid an older debt and has just gone back to the payer from ChooLink's side.
 *  - vendorPart: Paystack says fully_deducted  → nothing owed.
 *                Paystack says NOT fully       → owed = refund − deducted (what is still missing), never more than vendorPart.
 *                Paystack's answer is missing  → nothing is charged, NEEDS_REVIEW (an administrator is told; it is decided when Paystack answers).
 * Charging a vendor on a guess, or sending them a debt that Paystack already took, is exactly the bug this replaces.
 */
export function decideRefundDebt(split: RefundSplit, refundAmount: number, d: RefundDeduction | null): DebtDecision {
  const recovery = split.recoveryPart;
  const known = !!d && d.fullyDeducted !== null && (d.fullyDeducted === true || d.deductedPesewas !== null);
  if (!known) {
    return { status: "NEEDS_REVIEW", debtNow: recovery, undecided: split.vendorPart,
      note: "Paystack has not said yet how much of this refund it took back from payouts, so the vendor was not charged." };
  }
  if (d!.fullyDeducted) {
    return { status: recovery > 0 ? "CHARGED" : "NONE", debtNow: recovery, undecided: 0, note: "Paystack took the refund back from payouts itself." };
  }
  const missing = Math.max(0, refundAmount - (d!.deductedPesewas as number));
  const vendorOwes = Math.min(split.vendorPart, missing);
  const total = vendorOwes + recovery;
  return { status: total > 0 ? "CHARGED" : "NONE", debtNow: total, undecided: 0,
    note: vendorOwes > 0 ? "Paystack could not take all of this refund back from payouts; the rest is owed." : "Paystack took the vendor's share back." };
}
