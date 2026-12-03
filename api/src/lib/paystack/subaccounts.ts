import { PaystackClient } from "./client";
import type { BankData, CreateRefundInput, CreateSubaccountInput, RefundData, SubaccountData } from "./types";

/**
 * ChooLink additions to the paystack-kit: vendor payout subaccounts and refunds.
 *
 * Split model: every order payment is initialised with the vendor's `subaccount` and a flat `transaction_charge` (ChooLink's commission
 * plus any money the vendor owes back, see modules/payment). Paystack settles the rest to the vendor's bank or Mobile Money wallet itself,
 * so ChooLink never holds vendor money. `bearer: "account"` makes ChooLink pay the Paystack fee out of its commission.
 */

/** Creates a payout subaccount for a vendor. Paystack checks the account number against the bank / wallet provider. */
export async function createSubaccount(client: PaystackClient, input: CreateSubaccountInput): Promise<SubaccountData> {
  const res = await client.post<SubaccountData>("/subaccount", input);
  return res.data;
}

/** Updates a vendor's subaccount (new payout account, name). */
export async function updateSubaccount(client: PaystackClient, code: string, input: Partial<CreateSubaccountInput> & { active?: boolean }): Promise<SubaccountData> {
  const res = await client.request<SubaccountData>("PUT", `/subaccount/${encodeURIComponent(code)}`, input);
  return res.data;
}

/** Banks or Mobile Money providers that can receive payouts. type: "ghipss" (banks) or "mobile_money". */
export async function listBanks(client: PaystackClient, opts: { currency: string; type?: string }): Promise<BankData[]> {
  const q = new URLSearchParams({ currency: opts.currency, perPage: "100" });
  if (opts.type) q.set("type", opts.type);
  const res = await client.get<BankData[]>(`/bank?${q.toString()}`);
  return res.data;
}

/**
 * Starts a refund. Paystack takes the money from the main account's pending payout or balance; transaction fees are not returned.
 * The final outcome arrives later (refund.processed / refund.failed webhook, or fetchRefund).
 */
export async function createRefund(client: PaystackClient, input: CreateRefundInput): Promise<RefundData> {
  const res = await client.post<RefundData>("/refund", input);
  return res.data;
}

export async function fetchRefund(client: PaystackClient, id: number | string): Promise<RefundData> {
  const res = await client.get<RefundData>(`/refund/${encodeURIComponent(String(id))}`);
  return res.data;
}

/** Refunds Paystack has for one transaction (id or reference): used to check whether an earlier send already went through. */
export async function listRefundsForTransaction(client: PaystackClient, transaction: number | string): Promise<RefundData[]> {
  const res = await client.get<RefundData[]>(`/refund?transaction=${encodeURIComponent(String(transaction))}&perPage=100`);
  return Array.isArray(res.data) ? res.data : [];
}
