import type { EntityManager } from "typeorm";
import { percentToBps, pesewasToGhs, rowsOf, serviceFeeFor } from "@/lib/money/money";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Who pays Paystack's processing fee (platform setting `payments.paystack_fee_payer`).
 *  - PLATFORM: the payer pays exactly the order total. ChooLink bears Paystack's fee (as it always has).
 *  - CUSTOMER: the payer pays the order total PLUS `payments.customer_fee_percent` of it (rounded half up to the pesewa).
 *    The extra amount is ChooLink's, never the vendor's: it is added to `transaction_charge`, so the vendor's share is exactly the same.
 *    The percentage is ChooLink's own choice and is independent of what Paystack really takes (1.95% at the time of writing).
 * The fee applies to the order total (food + delivery), because that is what the payer is charged for.
 */
export type FeePayer = "PLATFORM" | "CUSTOMER";
export interface ServiceFee { payer: FeePayer; rateBps: number; feePesewas: number }

/** The fee for an order total under the settings in force right now. Pass `m` inside a transaction to read the settings without the cache. */
export async function computeServiceFee(orderTotalPesewas: number, m?: EntityManager): Promise<ServiceFee> {
  const payer = await PlatformSettingService.value("payments.paystack_fee_payer", m);
  if (payer !== "CUSTOMER") return { payer: "PLATFORM", rateBps: 0, feePesewas: 0 };
  const rateBps = percentToBps(await PlatformSettingService.value("payments.customer_fee_percent", m));
  return { payer: "CUSTOMER", rateBps, feePesewas: serviceFeeFor(orderTotalPesewas, rateBps) };
}

/** What the payer is shown. `serviceFeePercent` is null when there is no fee. */
export function serviceFeeDto(orderTotalPesewas: number, fee: { feePesewas: number; rateBps: number }) {
  return {
    serviceFeeGhs: pesewasToGhs(fee.feePesewas),
    serviceFeePercent: fee.feePesewas > 0 || fee.rateBps > 0 ? fee.rateBps / 100 : null,
    payableTotalGhs: pesewasToGhs(orderTotalPesewas + fee.feePesewas),
  };
}

interface Queryable { query: (sql: string, params?: unknown[]) => Promise<unknown> }

/**
 * Fee and total payable for an order, for screens:
 *  - already paid: what was actually charged (kept even if the settings change later);
 *  - waiting for payment: what a payment started now would charge;
 *  - anything else (cancelled, expired, unpaid and closed): no fee.
 */
export async function orderFeeSummary(db: Queryable, o: { id: string; total_pesewas: number; status: string }) {
  const paid = rowsOf<{ service_fee_pesewas: number; service_fee_bps: number }>(await db.query(
    `SELECT service_fee_pesewas, service_fee_bps FROM payments WHERE order_id = $1 AND status = 'PAID' AND NOT is_duplicate`, [o.id]))[0];
  if (paid) return serviceFeeDto(o.total_pesewas, { feePesewas: paid.service_fee_pesewas, rateBps: paid.service_fee_bps });
  if (o.status === "AWAITING_PAYMENT") return serviceFeeDto(o.total_pesewas, await computeServiceFee(o.total_pesewas));
  return serviceFeeDto(o.total_pesewas, { feePesewas: 0, rateBps: 0 });
}
