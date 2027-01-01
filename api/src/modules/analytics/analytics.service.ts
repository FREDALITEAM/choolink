import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { pesewasToGhs, rowsOf, num } from "@/lib/money/money";
import { toCsv } from "@/lib/http/csv";
import { PayoutsService } from "@/modules/payment/payouts.service";

/**
 * Analytics come ONLY from operational records (orders, payments, the money ledger). Nothing is estimated or hard-coded.
 * Definitions (also in the README):
 * Sales figures count only sales that STAND, on the cohort of orders PAID in the period (duplicate payments never count):
 *  - grossSales       order totals (food + delivery) of orders that were not rejected / cancelled / expired, minus the food refunded on them
 *                     (a refund's customer-paid Paystack fee is not food and is never subtracted here)
 *  - commission       ChooLink's commission on those standing sales (commission given back on refunds is already taken off)
 *  - netEarnings      grossSales − commission (what the vendor keeps from the sales that stand)
 *  - refunds          the food amount of orders that did NOT stand (rejected, timed out, cancelled, refunded), shown separately
 *  - paid out         what Paystack reports it paid to the vendor's payout account (read from the synced copy, see PayoutsService)
 *  - vendorShareAllocated  the vendor's share written to the ledger when customers paid; NOT a payout
 *  - platformRevenue  commission kept + customer-paid Paystack fees kept − Paystack fees (ChooLink's real income; NOT the transaction value)
 * Ghana is UTC+0 all year, so calendar days are UTC days.
 */
export interface Range { from: Date; to: Date; label: string }

export function rangeFrom(period: string | undefined, from?: Date, to?: Date): Range {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  switch (period ?? "month") {
    case "today": return { from: day, to: new Date(day.getTime() + 86_400_000), label: "today" };
    case "week": { const d = (day.getUTCDay() + 6) % 7; const start = new Date(day.getTime() - d * 86_400_000); return { from: start, to: new Date(start.getTime() + 7 * 86_400_000), label: "this week" }; }
    case "month": { const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)); return { from: start, to: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1)), label: "this month" }; }
    case "last30": return { from: new Date(day.getTime() - 29 * 86_400_000), to: new Date(day.getTime() + 86_400_000), label: "last 30 days" };
    case "custom": {
      if (!from || !to || to <= from) throw Errors.validation([{ field: "from", message: "A custom period needs from and to, with to after from" }]);
      if (to.getTime() - from.getTime() > 366 * 86_400_000) throw Errors.validation([{ field: "to", message: "A period can be at most 366 days" }]);
      return { from, to, label: "custom" };
    }
    default: throw Errors.validation([{ field: "period", message: "period must be today, week, month, last30 or custom" }]);
  }
}

const ghs = (v: unknown) => pesewasToGhs(num(v));
const OPEN_STATUSES = `('AWAITING_ACCEPTANCE','ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY','DELIVERY_ATTEMPTED')`;


/**
 * Sales that stand, per order paid in the period. For each order: refundedGoods = refunds − the customer-paid fee returned with them (clamped ≥ 0);
 * a rejected / cancelled / expired order stands for nothing; otherwise it stands for total − refundedGoods, and ChooLink keeps commission − commission reversed.
 * `gone` is the food amount that did not stand (a dead order's whole total, or the food refunded on a live one).
 */
const STANDING_ROWS = (vendorFilter: string) => `
  SELECT t.*, CASE WHEN t.dead THEN 0 ELSE GREATEST(0, t.total - t.refunded_goods) END AS stand_total,
         CASE WHEN t.dead THEN 0 ELSE GREATEST(0, t.commission - t.comm_rev) END AS stand_commission,
         CASE WHEN t.dead THEN t.total ELSE LEAST(t.total, t.refunded_goods) END AS gone
    FROM (SELECT o.id, o.vendor_id, o.paid_at, o.status IN ('REJECTED','CANCELLED','EXPIRED') AS dead, o.total_pesewas::bigint AS total, o.commission_pesewas::bigint AS commission,
                 o.delivery_fee_pesewas::bigint AS delivery, GREATEST(0, x.refunded - x.fee_rev) AS refunded_goods, x.comm_rev
            FROM orders o
            LEFT JOIN LATERAL (SELECT COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'REFUND'), 0)::bigint AS refunded,
                                      COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'SERVICE_FEE_REVERSED'), 0)::bigint AS fee_rev,
                                      COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'COMMISSION_REVERSED'), 0)::bigint AS comm_rev
                                 FROM ledger_entries l JOIN payments p ON p.id = l.payment_id WHERE l.order_id = o.id AND NOT p.is_duplicate) x ON true
           WHERE o.paid_at >= $1 AND o.paid_at < $2 ${vendorFilter}) t`;

async function standing(vendorId: string | null, r: Range) {
  const db = await getDataSource();
  const row = rowsOf<Record<string, string>>(await db.query(
    `SELECT count(*)::int AS paid_orders, count(*) FILTER (WHERE stand_total > 0)::int AS standing_orders, count(*) FILTER (WHERE gone > 0)::int AS gone_orders,
            COALESCE(sum(stand_total), 0)::text AS gross, COALESCE(sum(stand_commission), 0)::text AS commission, COALESCE(sum(gone), 0)::text AS gone,
            COALESCE(sum(delivery) FILTER (WHERE NOT dead), 0)::text AS delivery
       FROM (${STANDING_ROWS(vendorId ? "AND o.vendor_id = $3" : "")}) s`, vendorId ? [r.from, r.to, vendorId] : [r.from, r.to]))[0];
  return { paidOrders: num(row.paid_orders), standingOrders: num(row.standing_orders), goneOrders: num(row.gone_orders), gross: num(row.gross), commission: num(row.commission), gone: num(row.gone), delivery: num(row.delivery) };
}

/** Money figures for one vendor (or all when vendorId is null) over a period. */
async function money(vendorId: string | null, r: Range) {
  const db = await getDataSource();
  const v = vendorId ? "AND o.vendor_id = $3" : "";
  const args = vendorId ? [r.from, r.to, vendorId] : [r.from, r.to];
  const orders = await standing(vendorId, r);
  const ledger = rowsOf<{ entry_type: string; total: string }>(await db.query(
    `SELECT l.entry_type, COALESCE(sum(l.amount_pesewas),0)::text AS total FROM ledger_entries l JOIN payments p ON p.id = l.payment_id JOIN orders o ON o.id = l.order_id
      WHERE l.created_at >= $1 AND l.created_at < $2 ${v} AND (NOT p.is_duplicate OR l.entry_type IN ('CUSTOMER_PAYMENT','REFUND','PROVIDER_FEE')) GROUP BY l.entry_type`, args));
  const L = Object.fromEntries(ledger.map((x) => [x.entry_type, num(x.total)])) as Record<string, number>;
  const dupRefunds = rowsOf<{ t: string }>(await db.query(
    `SELECT COALESCE(sum(l.amount_pesewas),0)::text AS t FROM ledger_entries l JOIN payments p ON p.id = l.payment_id JOIN orders o ON o.id = l.order_id
      WHERE l.entry_type = 'REFUND' AND p.is_duplicate AND l.created_at >= $1 AND l.created_at < $2 ${v}`, args))[0].t;
  const refunds = (L.REFUND ?? 0) - num(dupRefunds);
  return {
    paidOrders: orders.paidOrders, standingOrders: orders.standingOrders, gone: orders.gone, goneOrders: orders.goneOrders,
    gross: orders.gross, commission: orders.commission, delivery: orders.delivery, refunds,
    commissionReversed: L.COMMISSION_REVERSED ?? 0, serviceFees: L.SERVICE_FEE ?? 0, serviceFeesReversed: L.SERVICE_FEE_REVERSED ?? 0, providerFees: L.PROVIDER_FEE ?? 0, customerPayments: L.CUSTOMER_PAYMENT ?? 0,
    allRefunds: L.REFUND ?? 0, settledToVendor: L.VENDOR_SHARE ?? 0, recoveryDeducted: L.RECOVERY_DEDUCTED ?? 0,
  };
}

async function recoveryOutstanding(vendorId: string | null): Promise<number> {
  const db = await getDataSource();
  const r = rowsOf<{ due: string }>(await db.query(
    `SELECT COALESCE(sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END), 0)::text AS due
       FROM ledger_entries WHERE entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED') ${vendorId ? "AND vendor_id = $1" : ""}`, vendorId ? [vendorId] : []))[0];
  return num(r.due);
}

async function series(vendorId: string | null, r: Range) {
  const db = await getDataSource();
  const rows = (await db.query(
    `SELECT d::date AS day, COALESCE(x.orders, 0)::int AS orders, COALESCE(x.gross, 0)::text AS gross
       FROM generate_series(date_trunc('day', $1::timestamptz AT TIME ZONE 'UTC'), date_trunc('day', ($2::timestamptz - interval '1 second') AT TIME ZONE 'UTC'), interval '1 day') d
       LEFT JOIN (SELECT date_trunc('day', s.paid_at AT TIME ZONE 'UTC') AS day, count(*) FILTER (WHERE s.stand_total > 0) AS orders, sum(s.stand_total) AS gross
                    FROM (${STANDING_ROWS(vendorId ? "AND o.vendor_id = $3" : "")}) s GROUP BY 1) x ON x.day = d
      ORDER BY d`, vendorId ? [r.from, r.to, vendorId] : [r.from, r.to])) as { day: string; orders: number; gross: string }[];
  return rows.map((x) => ({ day: String(x.day).slice(0, 10), orders: x.orders, grossGhs: ghs(x.gross) }));
}

async function statusCounts(vendorId: string | null, r: Range) {
  const db = await getDataSource();
  const rows = (await db.query(
    `SELECT CASE WHEN status = 'COMPLETED' THEN 'completed' WHEN status IN ${OPEN_STATUSES} THEN 'pending' WHEN status IN ('REJECTED','CANCELLED') THEN 'rejectedOrCancelled' ELSE 'other' END AS bucket,
            count(*)::int AS n FROM orders WHERE paid_at >= $1 AND paid_at < $2 ${vendorId ? "AND vendor_id = $3" : ""} GROUP BY 1`, vendorId ? [r.from, r.to, vendorId] : [r.from, r.to])) as { bucket: string; n: number }[];
  const m = Object.fromEntries(rows.map((x) => [x.bucket, x.n])) as Record<string, number>;
  return { total: (m.completed ?? 0) + (m.pending ?? 0) + (m.rejectedOrCancelled ?? 0), completed: m.completed ?? 0, pending: m.pending ?? 0, rejectedOrCancelled: m.rejectedOrCancelled ?? 0 };
}

async function topMeals(vendorId: string | null, r: Range, limit = 10) {
  const db = await getDataSource();
  const rows = (await db.query(
    `SELECT oi.meal_id, max(oi.meal_name) AS meal_name, max(o.vendor_name) AS vendor_name, sum(oi.quantity)::int AS quantity, count(DISTINCT o.id)::int AS orders, sum(oi.line_total_pesewas)::text AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.paid_at >= $1 AND o.paid_at < $2 AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED') ${vendorId ? "AND o.vendor_id = $3" : ""}
      GROUP BY oi.meal_id ORDER BY quantity DESC, revenue DESC LIMIT ${limit}`, vendorId ? [r.from, r.to, vendorId] : [r.from, r.to])) as { meal_id: string; meal_name: string; vendor_name: string; quantity: number; orders: number; revenue: string }[];
  return rows.map((x) => ({ mealId: x.meal_id, mealName: x.meal_name, vendorName: x.vendor_name, quantity: x.quantity, orders: x.orders, revenueGhs: ghs(x.revenue) }));
}

/** The platform's money figures for any period (also used by the finance screens, so every screen agrees). */
export async function platformMoney(r: Range) { return money(null, r); }

export const AnalyticsService = {
  async vendor(vendorId: string, r: Range) {
    const db = await getDataSource();
    const [mny, counts, daily, best, outstanding] = await Promise.all([money(vendorId, r), statusCounts(vendorId, r), series(vendorId, r), topMeals(vendorId, r), recoveryOutstanding(vendorId)]);
    const low = (await db.query(
      `SELECT m.id, m.name, COALESCE(sum(oi.quantity) FILTER (WHERE o.id IS NOT NULL), 0)::int AS quantity FROM meals m
         LEFT JOIN order_items oi ON oi.meal_id = m.id LEFT JOIN orders o ON o.id = oi.order_id AND o.paid_at >= $1 AND o.paid_at < $2 AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED')
        WHERE m.vendor_id = $3 AND NOT m.is_archived GROUP BY m.id ORDER BY quantity ASC, m.name LIMIT 5`, [r.from, r.to, vendorId])) as { id: string; name: string; quantity: number }[];
    const extras = (await db.query(
      `SELECT max(e.extra_name) AS name, sum(e.quantity * oi.quantity)::int AS quantity FROM order_item_extras e JOIN order_items oi ON oi.id = e.order_item_id JOIN orders o ON o.id = oi.order_id
        WHERE o.vendor_id = $3 AND o.paid_at >= $1 AND o.paid_at < $2 AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED') GROUP BY e.extra_id ORDER BY quantity DESC LIMIT 5`, [r.from, r.to, vendorId])) as { name: string; quantity: number }[];
    const recent = (await db.query(
      `SELECT id, code, status, total_pesewas, fulfilment, paid_at FROM orders WHERE vendor_id = $1 AND paid_at IS NOT NULL ORDER BY paid_at DESC LIMIT 10`, [vendorId])) as { id: string; code: string; status: string; total_pesewas: number; fulfilment: string; paid_at: Date }[];
    const net = mny.gross - mny.commission;
    const payouts = await PayoutsService.forVendor(vendorId, r.from, r.to);
    // "Best-selling" needs real data: at least 3 orders for the meal in the period.
    return {
      period: { from: r.from, to: r.to, label: r.label },
      orders: counts,
      money: {
        grossSalesGhs: pesewasToGhs(mny.gross), commissionGhs: pesewasToGhs(mny.commission), netEarningsGhs: pesewasToGhs(net), standingOrders: mny.standingOrders,
        // Orders that did not stand (rejected, timed out, cancelled, refunded), at their FOOD amount; the customer's service fee is never included.
        refundsGhs: pesewasToGhs(mny.gone), refundedOrders: mny.goneOrders,
        commissionReturnedOnRefundsGhs: pesewasToGhs(mny.commissionReversed),
        // Real payout figures from Paystack. settledToYourAccountGhs is the old name of paidOut and is kept so existing screens keep working.
        payouts, settledToYourAccountGhs: payouts.totals.paidOutGhs,
        recoveredFromPaymentsGhs: pesewasToGhs(mny.recoveryDeducted),
        owedToChooLinkNowGhs: pesewasToGhs(Math.max(0, outstanding)),
        notes: "Sales, commission and net count only orders that stand. Rejected, timed-out, cancelled and refunded orders are shown separately as refunds, at the food amount. Payout figures are as reported by Paystack.",
      },
      daily,
      bestSellers: best.filter((b) => b.orders >= 3),
      lowerSellers: low.map((x) => ({ mealId: x.id, mealName: x.name, quantity: x.quantity })),
      popularExtras: extras,
      recentOrders: recent.map((o) => ({ id: o.id, code: o.code, status: o.status, totalGhs: pesewasToGhs(o.total_pesewas), fulfilment: o.fulfilment, paidAt: o.paid_at })),
    };
  },

  async platform(r: Range) {
    const db = await getDataSource();
    const [mny, counts, daily, meals, outstanding] = await Promise.all([money(null, r), statusCounts(null, r), series(null, r), topMeals(null, r), recoveryOutstanding(null)]);
    const people = rowsOf<Record<string, number>>(await db.query(
      `SELECT (SELECT count(*)::int FROM users u WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)) AS customers,
              (SELECT count(*)::int FROM users u WHERE u.created_at >= $1 AND u.created_at < $2 AND u.status = 'ACTIVE') AS new_customers,
              (SELECT count(*)::int FROM vendors) AS vendors,
              (SELECT count(*)::int FROM vendors WHERE status = 'VERIFIED' AND payout_status = 'ACTIVE') AS selling_vendors,
              (SELECT count(DISTINCT vendor_id)::int FROM orders WHERE paid_at >= $1 AND paid_at < $2) AS vendors_with_orders,
              (SELECT count(*)::int FROM vendors WHERE status IN ('PENDING_REVIEW','CHANGES_REQUESTED')) AS pending_applications`, [r.from, r.to]))[0];
    const fixed = rowsOf<Record<string, number>>(await db.query(
      `SELECT count(*) FILTER (WHERE paid_at >= date_trunc('day', now()))::int AS today,
              count(*) FILTER (WHERE paid_at >= date_trunc('week', now()))::int AS week,
              count(*) FILTER (WHERE paid_at >= date_trunc('month', now()))::int AS month
         FROM orders WHERE paid_at >= date_trunc('month', now()) - interval '7 days'`))[0];
    const vendors = (await db.query(
      `SELECT s.vendor_id, (SELECT name FROM vendors WHERE id = s.vendor_id) AS vendor_name, count(*) FILTER (WHERE s.stand_total > 0)::int AS paid_orders,
              (SELECT count(*)::int FROM orders c WHERE c.vendor_id = s.vendor_id AND c.status = 'COMPLETED' AND c.paid_at >= $1 AND c.paid_at < $2) AS completed,
              COALESCE(sum(s.stand_total),0)::text AS gross, COALESCE(sum(s.stand_commission),0)::text AS commission
         FROM (${STANDING_ROWS("")}) s GROUP BY s.vendor_id HAVING sum(s.stand_total) > 0 ORDER BY sum(s.stand_total) DESC LIMIT 10`, [r.from, r.to])) as { vendor_id: string; vendor_name: string; completed: number; paid_orders: number; gross: string; commission: string }[];
    const categories = (await db.query(
      `SELECT c.name, sum(oi.quantity)::int AS quantity FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN meals m ON m.id = oi.meal_id JOIN categories c ON c.id = m.category_id
        WHERE o.paid_at >= $1 AND o.paid_at < $2 AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED') GROUP BY c.id, c.name ORDER BY quantity DESC LIMIT 10`, [r.from, r.to])) as { name: string; quantity: number }[];
    const newVendors = (await db.query(`SELECT id, name, status, town, created_at FROM vendors ORDER BY created_at DESC LIMIT 5`)) as Record<string, unknown>[];
    const activity = (await db.query(
      `SELECT a.action, a.summary, a.entity_type, a.entity_id, a.created_at, u.first_name || ' ' || u.last_name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.action IN ('vendor.apply','vendor.approve','vendor.suspend','order.cancel','refund.fail','payment.duplicate','community.remove','platform_setting.update','auth.register')
        ORDER BY a.created_at DESC LIMIT 15`)) as Record<string, unknown>[];
    const lowAvailability = (await db.query(
      `SELECT v.id, v.name, count(*) FILTER (WHERE NOT m.is_available)::int AS sold_out, count(*)::int AS meals FROM vendors v JOIN meals m ON m.vendor_id = v.id AND NOT m.is_archived
        WHERE v.status = 'VERIFIED' GROUP BY v.id HAVING count(*) FILTER (WHERE NOT m.is_available) * 2 >= count(*) ORDER BY sold_out DESC LIMIT 10`)) as Record<string, unknown>[];
    const platformRevenue = mny.commission + mny.serviceFees - mny.serviceFeesReversed - mny.providerFees;
    const payoutTotals = await PayoutsService.platformTotals(r.from, r.to);
    return {
      period: { from: r.from, to: r.to, label: r.label },
      people: { customers: people.customers, newCustomers: people.new_customers, vendors: people.vendors, sellingVendors: people.selling_vendors, vendorsWithOrders: people.vendors_with_orders, pendingApplications: people.pending_applications },
      orders: { ...counts, paidToday: fixed.today, paidThisWeek: fixed.week, paidThisMonth: fixed.month },
      money: {
        customerPaymentsGhs: pesewasToGhs(mny.customerPayments), grossTransactionValueGhs: pesewasToGhs(mny.gross), refundsGhs: pesewasToGhs(mny.refunds), notStandingGhs: pesewasToGhs(mny.gone), notStandingOrders: mny.goneOrders,
        duplicatePaymentsRefundedGhs: pesewasToGhs(mny.allRefunds - mny.refunds),
        commissionGhs: pesewasToGhs(mny.commission), commissionReversedGhs: pesewasToGhs(mny.commissionReversed),
        serviceFeesCollectedGhs: pesewasToGhs(mny.serviceFees), serviceFeesRefundedGhs: pesewasToGhs(mny.serviceFeesReversed), paystackFeesGhs: pesewasToGhs(mny.providerFees),
        platformRevenueGhs: pesewasToGhs(platformRevenue),
        // settledToVendorsGhs is the old name; it is now what Paystack really paid out. The ledger's vendor share is only what was ALLOCATED at payment time.
        vendorShareAllocatedGhs: pesewasToGhs(mny.settledToVendor), settledToVendorsGhs: payoutTotals.paidOutToVendorsGhs, payouts: payoutTotals, owedByVendorsGhs: pesewasToGhs(Math.max(0, outstanding)),
        notes: "Gross transaction value counts only sales that stand and is NOT ChooLink's income. Refunds = money returned to payers (including customer-paid Paystack fees); not-standing = food amount of orders that did not stand. Platform revenue = commission kept (already net of commission given back on refunds) + Paystack fees paid by customers (service fees) − service fees given back on refunds − Paystack fees.",
      },
      daily,
      topVendors: vendors.map((v) => ({ vendorId: v.vendor_id, vendorName: v.vendor_name, paidOrders: v.paid_orders, completedOrders: v.completed, grossSalesGhs: ghs(v.gross), commissionGhs: ghs(v.commission) })),
      topMeals: meals, popularCategories: categories, newVendors, lowAvailabilityVendors: lowAvailability, recentActivity: activity,
    };
  },

  /** Vendors with money still owed back to ChooLink (refunds of orders already settled to them). */
  async vendorBalances() {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT v.id, v.name, sum(CASE WHEN l.entry_type = 'VENDOR_RECOVERY_DUE' THEN l.amount_pesewas ELSE -l.amount_pesewas END)::text AS due
         FROM ledger_entries l JOIN vendors v ON v.id = l.vendor_id WHERE l.entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED')
        GROUP BY v.id, v.name HAVING sum(CASE WHEN l.entry_type = 'VENDOR_RECOVERY_DUE' THEN l.amount_pesewas ELSE -l.amount_pesewas END) <> 0 ORDER BY 3 DESC`)) as { id: string; name: string; due: string }[];
    return rows.map((r) => ({ vendorId: r.id, vendorName: r.name, owedGhs: ghs(r.due) }));
  },

  /* ───── CSV reports ───── */
  async ordersCsv(vendorId: string | null, r: Range): Promise<string> {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT o.code, o.paid_at, o.status, o.payment_status, o.payment_mode, o.fulfilment, o.vendor_name, o.items_subtotal_pesewas, o.delivery_fee_pesewas, o.total_pesewas,
              o.commission_pesewas, (SELECT string_agg(oi.quantity || ' x ' || oi.meal_name, '; ' ORDER BY oi.sort_order) FROM order_items oi WHERE oi.order_id = o.id) AS items,
              COALESCE((SELECT sum(rf.amount_pesewas) FROM refunds rf JOIN payments p ON p.id = rf.payment_id WHERE rf.order_id = o.id AND rf.status = 'COMPLETED' AND NOT p.is_duplicate), 0) AS refunded
         FROM orders o WHERE o.paid_at >= $1 AND o.paid_at < $2 ${vendorId ? "AND o.vendor_id = $3" : ""} ORDER BY o.paid_at LIMIT 20000`, vendorId ? [r.from, r.to, vendorId] : [r.from, r.to])) as Record<string, unknown>[];
    return toCsv(
      ["Order", "Paid at", "Status", "Payment status", "Paid by", "Fulfilment", "Vendor", "Items", "Food (GHS)", "Delivery (GHS)", "Total (GHS)", "Commission (GHS)", "Refunded (GHS)"],
      rows.map((x) => [x.code, x.paid_at, x.status, x.payment_status, x.payment_mode, x.fulfilment, x.vendor_name, x.items, ghs(x.items_subtotal_pesewas), ghs(x.delivery_fee_pesewas),
        ghs(x.total_pesewas), ghs(x.commission_pesewas), ghs(x.refunded)]));
  },

  async commissionCsv(r: Range): Promise<string> {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT v.name, v.slug,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'PLATFORM_COMMISSION' AND NOT p.is_duplicate), 0) AS commission,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'COMMISSION_REVERSED'), 0) AS reversed,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'SERVICE_FEE' AND NOT p.is_duplicate), 0) AS service_fees,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'SERVICE_FEE_REVERSED' AND NOT p.is_duplicate), 0) AS service_fees_reversed,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'PROVIDER_FEE'), 0) AS fees,
              COALESCE(sum(l.amount_pesewas) FILTER (WHERE l.entry_type = 'VENDOR_SHARE' AND NOT p.is_duplicate), 0) AS settled
         FROM ledger_entries l JOIN vendors v ON v.id = l.vendor_id JOIN payments p ON p.id = l.payment_id
        WHERE l.created_at >= $1 AND l.created_at < $2 GROUP BY v.id ORDER BY 3 DESC`, [r.from, r.to])) as Record<string, unknown>[];
    return toCsv(["Vendor", "Slug", "Commission (GHS)", "Commission reversed (GHS)", "Service fees paid by customers (GHS)", "Service fees refunded (GHS)", "Paystack fees (GHS)", "Net platform revenue (GHS)", "Settled to vendor (GHS)"],
      rows.map((x) => [x.name, x.slug, ghs(x.commission), ghs(x.reversed), ghs(x.service_fees), ghs(x.service_fees_reversed), ghs(x.fees),
        pesewasToGhs(num(x.commission) - num(x.reversed) + num(x.service_fees) - num(x.service_fees_reversed) - num(x.fees)), ghs(x.settled)]));
  },
};
