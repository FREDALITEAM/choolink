import { getDataSource } from "@/database/data-source";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Insights for a store: WHEN customers order, WHO comes back, and WHAT does not sell. Read-only, from the store's own orders.
 * An order is counted when it was paid in the period and did not die (rejected, cancelled, expired) and was not refunded in full.
 * Times are Ghana time (UTC+0). Customers are shown by first name and last initial only; no phone or e-mail leaves this endpoint.
 */
const COUNTED = `o.paid_at IS NOT NULL AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED') AND o.payment_status <> 'REFUNDED'`;
const MIN_FOR_PATTERNS = 20; // fewer orders than this are too few to call anything busy or slow

export const InsightsService = {
  async forVendor(vendorId: string, r: { from: Date; to: Date; label: string }) {
    const db = await getDataSource();
    const args = [vendorId, r.from, r.to];
    const base = `FROM orders o WHERE o.vendor_id = $1 AND ${COUNTED} AND o.paid_at >= $2 AND o.paid_at < $3`;
    const tot = rowsOf<{ n: number; sales: string }>(await db.query(`SELECT count(*)::int AS n, COALESCE(sum(o.items_subtotal_pesewas), 0)::text AS sales ${base}`, args))[0];
    const orders = tot.n; const sales = Number(tot.sales);
    const hourRows = rowsOf<{ h: number; n: number }>(await db.query(`SELECT extract(hour FROM o.paid_at AT TIME ZONE 'UTC')::int AS h, count(*)::int AS n ${base} GROUP BY 1`, args));
    const dayRows = rowsOf<{ d: number; n: number; s: string }>(await db.query(`SELECT extract(isodow FROM o.paid_at AT TIME ZONE 'UTC')::int AS d, count(*)::int AS n, COALESCE(sum(o.items_subtotal_pesewas),0)::text AS s ${base} GROUP BY 1`, args));
    const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: hourRows.find((x) => x.h === h)?.n ?? 0 }));
    const byWeekday = Array.from({ length: 7 }, (_, i) => ({ day: i + 1, orders: dayRows.find((x) => x.d === i + 1)?.n ?? 0, salesGhs: pesewasToGhs(Number(dayRows.find((x) => x.d === i + 1)?.s ?? 0)) }));
    const enough = orders >= MIN_FOR_PATTERNS;
    const busiestHours = enough ? [...byHour].filter((x) => x.orders > 0).sort((a, b) => b.orders - a.orders || a.hour - b.hour).slice(0, 3) : [];
    const slowestDays = enough ? [...byWeekday].sort((a, b) => a.orders - b.orders || a.day - b.day).slice(0, 2) : [];
    const busiestDays = enough ? [...byWeekday].filter((x) => x.orders > 0).sort((a, b) => b.orders - a.orders || a.day - b.day).slice(0, 2) : [];

    const cust = rowsOf<{ customers: number; repeat: number; returning: number }>(await db.query(
      `WITH c AS (SELECT o.customer_user_id AS u, count(*)::int AS n ${base} AND o.customer_user_id IS NOT NULL GROUP BY 1)
       SELECT count(*)::int AS customers, count(*) FILTER (WHERE n >= 2)::int AS repeat,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM orders p WHERE p.vendor_id = $1 AND p.customer_user_id = c.u AND p.paid_at < $2 AND p.status NOT IN ('REJECTED','CANCELLED','EXPIRED') AND p.payment_status <> 'REFUNDED'))::int AS returning
         FROM c`, args))[0];
    const top = rowsOf<{ first_name: string; last_name: string; n: number; spent: string }>(await db.query(
      `SELECT u.first_name, u.last_name, count(*)::int AS n, sum(o.items_subtotal_pesewas)::text AS spent ${base.replace("FROM orders o", "FROM orders o JOIN users u ON u.id = o.customer_user_id")}
        GROUP BY o.customer_user_id, u.first_name, u.last_name HAVING count(*) >= 2 ORDER BY n DESC, sum(o.items_subtotal_pesewas) DESC LIMIT 5`, args));

    const never = rowsOf<{ id: string; name: string }>(await db.query(
      `SELECT m.id, m.name FROM meals m WHERE m.vendor_id = $1 AND NOT m.is_archived AND m.is_available AND m.created_at < $3
          AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.meal_id = m.id AND ${COUNTED} AND o.paid_at >= $2 AND o.paid_at < $3)
        ORDER BY m.name LIMIT 10`, args));
    const threshold = Number(await PlatformSettingService.value("menu.low_stock_threshold"));
    const stockOn = (await PlatformSettingService.value("menu.stock_tracking")) === true;
    const lowStock = stockOn ? rowsOf<{ id: string; name: string; q: number }>(await db.query(
      `SELECT id, name, stock_quantity AS q FROM meals WHERE vendor_id = $1 AND NOT is_archived AND stock_quantity IS NOT NULL AND stock_quantity <= GREATEST($2::int, 0) ORDER BY stock_quantity, name LIMIT 20`, [vendorId, threshold])) : [];
    const first = (n: string, l: string) => `${n} ${l ? `${l.charAt(0)}.` : ""}`.trim();
    return {
      period: { from: r.from, to: r.to, label: r.label },
      summary: { orders, salesGhs: pesewasToGhs(sales), averageOrderGhs: orders ? pesewasToGhs(Math.round(sales / orders)) : "0.00", enoughOrdersForPatterns: enough, minOrdersForPatterns: MIN_FOR_PATTERNS },
      byHour, byWeekday, busiestHours, busiestDays, slowestDays,
      customers: { ordered: cust.customers, repeat: cust.repeat, returning: cust.returning, new: cust.customers - cust.returning,
        repeatRatePercent: cust.customers ? Math.round((cust.repeat / cust.customers) * 100) : 0,
        topRepeat: top.map((t) => ({ name: first(t.first_name, t.last_name), orders: t.n, spentGhs: pesewasToGhs(Number(t.spent)) })) },
      neverSold: never.map((x) => ({ mealId: x.id, mealName: x.name })),
      lowStock: lowStock.map((x) => ({ mealId: x.id, mealName: x.name, stockQuantity: x.q })),
      notes: "Orders are counted when paid in the period and not rejected, cancelled, expired or fully refunded. Times are Ghana time. Customers are shown by first name and last initial only.",
    };
  },
};
