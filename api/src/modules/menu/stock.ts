import type { EntityManager } from "typeorm";
import { appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { rowsOf } from "@/lib/money/money";
import { notify, vendorMemberIds } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Optional portions-left count per meal (`meals.stock_quantity`, NULL = not counted).
 *  - Taken when an order is created (the unpaid order holds the portions), given back when an UNPAID order is cancelled, expires or is edited.
 *    A paid order keeps its portions: the food is being made, the vendor corrects the count by hand if it is cancelled.
 *  - Meals are locked in id order, so two orders with the same meals in a different order can never deadlock.
 *  - At 0 the meal is switched to sold out by the system (`auto_sold_out`); restocking switches it back on. A vendor's own switch is never undone.
 *  - A low-stock alert (and a sold-out alert) goes to the store's team once per restock (`low_stock_alerted`).
 */
export const stockOn = async (m: EntityManager) => (await PlatformSettingService.value("menu.stock_tracking", m)) === true;

interface Held { mealId: string; quantity: number }

/** Takes portions for an order's lines. Returns how many portions were taken per meal (only for counted meals). Throws 409 `stock_changed` when there are not enough. */
export async function reserveStock(m: EntityManager, lines: Held[]): Promise<Map<string, number>> {
  const taken = new Map<string, number>();
  if (!(await stockOn(m))) return taken;
  const want = new Map<string, number>();
  for (const l of lines) want.set(l.mealId, (want.get(l.mealId) ?? 0) + l.quantity);
  const ids = [...want.keys()].sort();
  if (!ids.length) return taken;
  const rows = rowsOf<{ id: string; name: string; vendor_id: string; stock_quantity: number | null; low_stock_alerted: boolean }>(await m.query(
    `SELECT id, name, vendor_id, stock_quantity, low_stock_alerted FROM meals WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ids]));
  const threshold = Number(await PlatformSettingService.value("menu.low_stock_threshold", m));
  for (const r of rows) {
    if (r.stock_quantity === null) continue;
    const q = want.get(r.id)!;
    if (r.stock_quantity < q) throw appError(ErrorCodes.MEAL_UNAVAILABLE, r.stock_quantity > 0 ? `Only ${r.stock_quantity} ${r.name} left. Please lower the quantity.` : `${r.name} has just sold out.`, 409, "stock_changed");
    const left = r.stock_quantity - q;
    const out = left === 0;
    const low = !out && threshold > 0 && left <= threshold;
    await m.query(
      `UPDATE meals SET stock_quantity = $2, is_available = CASE WHEN $3::boolean THEN false ELSE is_available END, auto_sold_out = CASE WHEN $3::boolean THEN true ELSE auto_sold_out END,
              low_stock_alerted = low_stock_alerted OR $4::boolean OR $3::boolean WHERE id = $1`, [r.id, left, out, low]);
    taken.set(r.id, q);
    // Sold-out: always told. Low stock: once per restock (the row is locked, so the flag read above is current).
    if (out || (low && !r.low_stock_alerted)) {
      await notify(m, { type: NotificationType.VENDOR_LOW_STOCK, userIds: await vendorMemberIds(m, r.vendor_id), vendorId: r.vendor_id,
        title: out ? `${r.name} is sold out` : `Low stock: ${r.name}`,
        body: out ? `${r.name} reached 0 portions and was switched to sold out. Add stock to sell it again.` : `Only ${left} portion${left === 1 ? "" : "s"} of ${r.name} left.`,
        url: `/vendor/menu`, dedupeKey: `low-stock:${r.id}:${out ? "out" : "low"}:${r.stock_quantity}`, push: { urgency: "normal" } });
    }
  }
  return taken;
}

/** Gives back what an unpaid order held: stock and deal portions (both in id order). Idempotent: the reservation is zeroed on the line in the same statement. */
export async function releaseReservations(m: EntityManager, orderId: string): Promise<void> {
  const held = rowsOf<{ id: string; meal_id: string; deal_id: string | null; deal_portions: number; stock_reserved: number }>(await m.query(
    `SELECT id, meal_id, deal_id, deal_portions, stock_reserved FROM order_items WHERE order_id = $1 AND (deal_portions > 0 OR stock_reserved > 0) ORDER BY meal_id, id FOR UPDATE`, [orderId]));
  if (!held.length) return;
  const stock = new Map<string, number>(); const deals = new Map<string, number>();
  for (const h of held) {
    if (h.stock_reserved > 0) stock.set(h.meal_id, (stock.get(h.meal_id) ?? 0) + h.stock_reserved);
    if (h.deal_portions > 0 && h.deal_id) deals.set(h.deal_id, (deals.get(h.deal_id) ?? 0) + h.deal_portions);
  }
  await m.query(`UPDATE order_items SET deal_portions = 0, stock_reserved = 0 WHERE id = ANY($1::uuid[])`, [held.map((h) => h.id)]);
  const threshold = Number(await PlatformSettingService.value("menu.low_stock_threshold", m));
  for (const mealId of [...stock.keys()].sort()) {
    await m.query(
      `UPDATE meals SET stock_quantity = stock_quantity + $2, is_available = CASE WHEN auto_sold_out THEN true ELSE is_available END, auto_sold_out = false,
              low_stock_alerted = CASE WHEN stock_quantity + $2 > $3 THEN false ELSE low_stock_alerted END
        WHERE id = $1 AND stock_quantity IS NOT NULL`, [mealId, stock.get(mealId), threshold]);
  }
  for (const dealId of [...deals.keys()].sort()) {
    await m.query(`UPDATE meal_deals SET portions_used = GREATEST(0, portions_used - $2) WHERE id = $1`, [dealId, deals.get(dealId)]);
  }
}

/** Vendor sets the count (null = stop counting). Switches the meal on/off by the rules above. Call inside a transaction with the meal row locked. */
export async function applyStockChange(m: EntityManager, mealId: string, stock: number | null): Promise<void> {
  const threshold = Number(await PlatformSettingService.value("menu.low_stock_threshold", m));
  if (stock === null) {
    await m.query(`UPDATE meals SET stock_quantity = NULL, is_available = CASE WHEN auto_sold_out THEN true ELSE is_available END, auto_sold_out = false, low_stock_alerted = false WHERE id = $1`, [mealId]);
    return;
  }
  await m.query(
    `UPDATE meals SET stock_quantity = $2,
            is_available = CASE WHEN $2 = 0 THEN false WHEN auto_sold_out THEN true ELSE is_available END,
            auto_sold_out = ($2 = 0),
            low_stock_alerted = CASE WHEN $2 > $3 THEN false ELSE low_stock_alerted END
      WHERE id = $1`, [mealId, stock, threshold]);
}
