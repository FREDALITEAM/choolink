import type { PaystackClient } from "./client";

/**
 * Paystack settlements (payouts). One list holds the main account's settlements AND every subaccount's; a subaccount's rows carry
 * `subaccount.subaccount_code`. Amounts are in pesewas. Everything here is READ-ONLY and defensive: a row that does not look right is dropped
 * (and counted), never guessed at, because these figures end up in front of vendors.
 */
export interface SettlementRow {
  id: number;
  status: "pending" | "success" | "failed" | "processing" | string;
  totalPesewas: number;
  deductionsPesewas: number;
  effectivePesewas: number;
  feesPesewas: number;
  settlementDate: Date | null;
  createdAt: Date | null;
  subaccountCode: string | null;
  subaccountActive: boolean | null;
  subaccountVerified: boolean | null;
  vendorIdHint: string | null;
}

const asInt = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && Number.isInteger(v) && v >= 0 ? v : v === null || v === undefined ? 0 : null);
const asDate = (v: unknown): Date | null => { if (typeof v !== "string") return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
const asBool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : null);

/** Turns one Paystack settlement object into our shape, or null when an amount or the id is not a clean number. */
export function parseSettlement(raw: unknown): SettlementRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "number" || !Number.isSafeInteger(r.id) || typeof r.status !== "string") return null;
  const total = asInt(r.total_amount), deductions = asInt(r.deductions), effective = asInt(r.effective_amount), fees = asInt(r.total_fees);
  if (total === null || deductions === null || effective === null || fees === null) return null;
  const sub = r.subaccount && typeof r.subaccount === "object" ? (r.subaccount as Record<string, unknown>) : null;
  const meta = sub?.metadata && typeof sub.metadata === "object" ? (sub.metadata as Record<string, unknown>) : null;
  return {
    id: r.id, status: r.status.toLowerCase(), totalPesewas: total, deductionsPesewas: deductions, effectivePesewas: effective, feesPesewas: fees,
    settlementDate: asDate(r.settlement_date), createdAt: asDate(r.createdAt) ?? asDate(r.created_at),
    subaccountCode: typeof sub?.subaccount_code === "string" ? sub.subaccount_code : null,
    subaccountActive: asBool(sub?.active), subaccountVerified: asBool(sub?.is_verified),
    vendorIdHint: typeof meta?.vendorId === "string" ? meta.vendorId : null,
  };
}

export interface ListResult<T> { rows: T[]; dropped: number; pageCount: number }

/** One page of settlements, newest first (Paystack's order). `from` limits how far back to look. */
export async function listSettlements(client: PaystackClient, opts: { page: number; perPage?: number; from?: Date; status?: string }): Promise<ListResult<SettlementRow>> {
  const q = new URLSearchParams({ perPage: String(opts.perPage ?? 100), page: String(opts.page) });
  if (opts.from) q.set("from", opts.from.toISOString());
  if (opts.status) q.set("status", opts.status);
  const res = await client.get<unknown[]>(`/settlement?${q.toString()}`);
  const data = Array.isArray(res.data) ? res.data : [];
  const rows: SettlementRow[] = [];
  let dropped = 0;
  for (const d of data) { const p = parseSettlement(d); if (p) rows.push(p); else dropped += 1; }
  const pc = Number((res.meta as { pageCount?: unknown } | undefined)?.pageCount);
  return { rows, dropped, pageCount: Number.isFinite(pc) && pc > 0 ? pc : 1 };
}

/** The payment references that make up one settlement (all pages, capped). */
export async function listSettlementPayments(client: PaystackClient, settlementId: number, maxPages = 20): Promise<string[]> {
  const out = new Set<string>();
  for (let page = 1; page <= maxPages; page++) {
    const res = await client.get<unknown[]>(`/settlement/${encodeURIComponent(String(settlementId))}/transactions?perPage=100&page=${page}`);
    for (const t of Array.isArray(res.data) ? res.data : []) {
      const ref = transactionReference(t);
      if (ref) out.add(ref);
    }
    const pc = Number((res.meta as { pageCount?: unknown } | undefined)?.pageCount);
    if (!Number.isFinite(pc) || page >= pc) break;
  }
  return [...out];
}

/** What Paystack says about taking a refund back out of payouts. `deducted` is the TOTAL taken across the vendor's and ChooLink's payouts. */
export interface RefundDeduction {
  status: string | null;
  amountPesewas: number | null;
  deductedPesewas: number | null;
  fullyDeducted: boolean | null;
  refundedAt: Date | null;
}

/** Reads the deduction fields of a Paystack refund object. Anything missing or malformed stays null ("unknown"), never zero. */
export function parseRefundDeduction(raw: unknown): RefundDeduction {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const fully = r.fully_deducted === true || r.fully_deducted === 1 || r.fully_deducted === "1" ? true
    : r.fully_deducted === false || r.fully_deducted === 0 || r.fully_deducted === "0" ? false : null;
  return {
    status: typeof r.status === "string" ? r.status.toLowerCase() : null, amountPesewas: int(r.amount), deductedPesewas: int(r.deducted_amount),
    fullyDeducted: fully, refundedAt: asDate(r.refunded_at),
  };
}

/** The payment reference of one item of a settlement's transaction list, whichever way Paystack nests it. */
export function transactionReference(t: unknown): string | null {
  if (!t || typeof t !== "object") return null;
  const o = t as Record<string, unknown>;
  const nested = o.transaction && typeof o.transaction === "object" ? (o.transaction as Record<string, unknown>) : null;
  for (const v of [o.reference, o.transaction_reference, o.trans_ref, nested?.reference]) if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}
