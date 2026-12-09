import { fitGsm7, gsm7Length, toGsm7 } from "@/lib/sms/gsm7";
import type { EntityManager } from "typeorm";
import { rowsOf } from "@/lib/money/money";
import type { OrderRow } from "./order.shared";

/** "6" becomes "06"; 100 and above are shown in full (never cut). */
export const formatDailyNumber = (n: number): string => String(n).padStart(2, "0");

/** The calendar day (Africa/Accra) as YYYY-MM-DD. Date columns arrive as local-midnight Dates from the driver, so local parts are exact. */
export function ymd(d: Date | string | null): string | null {
  if (!d) return null;
  if (typeof d === "string") return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Short label for messages: "06 (CL-MV5VVX)", or just the reference for orders that have no daily number. */
export const orderRef = (o: Pick<OrderRow, "code" | "daily_number">): string =>
  o.daily_number !== null && o.daily_number !== undefined ? `${formatDailyNumber(o.daily_number)} (${o.code})` : o.code;

/**
 * Gives the order its daily number. Call inside the transaction that holds the order row lock. Idempotent: an order that already has a
 * number keeps it (nothing is counted, nothing changes), so retries and repeated events can never assign a second one.
 */
export async function assignDailyNumber(m: EntityManager, o: OrderRow): Promise<number> {
  if (o.daily_number !== null && o.daily_number !== undefined) return o.daily_number;
  const c = rowsOf<{ day: string; n: number }>(await m.query(
    `INSERT INTO vendor_daily_order_counters (vendor_id, day, last_number)
     VALUES ($1, (now() AT TIME ZONE 'Africa/Accra')::date, 1)
     ON CONFLICT (vendor_id, day) DO UPDATE SET last_number = vendor_daily_order_counters.last_number + 1
     RETURNING day::text AS day, last_number AS n`, [o.vendor_id]))[0];
  const done = rowsOf(await m.query(`UPDATE orders SET daily_number = $2, daily_date = $3 WHERE id = $1 AND daily_number IS NULL RETURNING id`, [o.id, c.n, c.day]));
  if (!done.length) throw new Error("Order already numbered"); // cannot happen under the row lock; rolls back the counter if it ever did
  o.daily_number = c.n;
  o.daily_date = c.day;
  return c.n;
}

/**
 * "Ready for pickup" SMS, one standard GSM-7 segment (160 septets). The vendor name is the only free text: it is converted to GSM-7
 * and shortened if needed so the whole message always fits, and the code and number are never cut.
 */
export function readyPickupSms(vendorName: string, dailyNumber: number, collectionCode: string): string {
  const tpl = (v: string) => `Your order is READY at ${v}. Order number: ${formatDailyNumber(dailyNumber)} Collection code: ${collectionCode} Tell the vendor your order number and provide your code when collecting.`;
  const room = 160 - gsm7Length(tpl(""));
  const name = fitGsm7(toGsm7(vendorName), Math.max(room, 0)) || "the vendor";
  return tpl(name);
}
