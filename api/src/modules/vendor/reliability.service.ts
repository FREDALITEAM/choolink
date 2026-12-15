import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { Errors } from "@/lib/errors/errors";
import { adminIdsWith, dispatchAfterCommit, notify, vendorMemberIds } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Vendor reliability, from real paid orders only. An order "went through" unless the VENDOR made it fail: they did not answer in time
 * (rejection_kind TIMEOUT), said no (VENDOR) or cancelled after accepting (cancelled_by VENDOR). Customer cancels, admin decisions and
 * unpaid orders never count against a store. Judged only after `vendors.reliability_min_orders` paid orders in the period.
 */
interface Row {
  vendor_id: string; paid: number; accepted: number; timed_out: number; rejected: number; cancelled_by_vendor: number; completed: number; avg_accept_min: string | null; avg_prep_min: string | null;
}

const AGG = `count(*)::int AS paid,
  count(*) FILTER (WHERE accepted_at IS NOT NULL)::int AS accepted,
  count(*) FILTER (WHERE rejection_kind = 'TIMEOUT')::int AS timed_out,
  count(*) FILTER (WHERE rejection_kind = 'VENDOR')::int AS rejected,
  count(*) FILTER (WHERE cancelled_by = 'VENDOR')::int AS cancelled_by_vendor,
  count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
  round((avg(EXTRACT(EPOCH FROM (accepted_at - paid_at))) FILTER (WHERE accepted_at IS NOT NULL AND accepted_at >= paid_at) / 60.0)::numeric, 1)::text AS avg_accept_min,
  round((avg(EXTRACT(EPOCH FROM (ready_at - accepted_at))) FILTER (WHERE ready_at IS NOT NULL AND accepted_at IS NOT NULL AND ready_at >= accepted_at) / 60.0)::numeric, 1)::text AS avg_prep_min`;

async function config(days?: number) {
  const window = days && days >= 7 && days <= 90 ? Math.floor(days) : Number(await PlatformSettingService.value("vendors.reliability_window_days"));
  return { days: window, minOrders: Number(await PlatformSettingService.value("vendors.reliability_min_orders")), minPercent: Number(await PlatformSettingService.value("vendors.reliability_min_percent")) };
}

function dto(r: Row, c: { days: number; minOrders: number; minPercent: number }) {
  const failures = r.timed_out + r.rejected + r.cancelled_by_vendor;
  const percent = r.paid > 0 ? Math.round(((r.paid - failures) / r.paid) * 1000) / 10 : null;
  const judged = r.paid >= c.minOrders;
  return {
    periodDays: c.days, paidOrders: r.paid, completed: r.completed, accepted: r.accepted, failures,
    timedOut: r.timed_out, rejected: r.rejected, cancelledByVendor: r.cancelled_by_vendor,
    reliabilityPercent: percent, enoughOrders: judged, belowLevel: judged && percent !== null && percent < c.minPercent, levelPercent: c.minPercent, minOrders: c.minOrders,
    avgAcceptMinutes: r.avg_accept_min === null ? null : Number(r.avg_accept_min), avgPrepMinutes: r.avg_prep_min === null ? null : Number(r.avg_prep_min),
  };
}
const EMPTY = (vendorId: string): Row => ({ vendor_id: vendorId, paid: 0, accepted: 0, timed_out: 0, rejected: 0, cancelled_by_vendor: 0, completed: 0, avg_accept_min: null, avg_prep_min: null });

export const ReliabilityService = {
  async forVendor(vendorId: string, days?: number) {
    const db = await getDataSource();
    const c = await config(days);
    const r = rowsOf<Row>(await db.query(`SELECT vendor_id, ${AGG} FROM orders WHERE vendor_id = $1 AND paid_at IS NOT NULL AND paid_at > now() - make_interval(days => $2) GROUP BY vendor_id`, [vendorId, c.days]))[0];
    return dto(r ?? EMPTY(vendorId), c);
  },

  async adminForVendor(vendorId: string, days?: number) {
    const db = await getDataSource();
    const v = rowsOf<{ id: string; name: string }>(await db.query(`SELECT id, name FROM vendors WHERE id = $1`, [vendorId]))[0];
    if (!v) throw Errors.notFound("Vendor");
    return { vendor: { id: v.id, name: v.name }, ...(await this.forVendor(vendorId, days)) };
  },

  /** Vendors with paid orders in the period, lowest reliability first. */
  async adminList(q: { below?: boolean; page: number; limit: number; skip: number }) {
    const db = await getDataSource();
    const c = await config();
    const rows = rowsOf<Row & { name: string; slug: string; is_test_vendor: boolean }>(await db.query(
      `SELECT o.vendor_id, v.name, v.slug, v.is_test_vendor, ${AGG.replace(/\b(accepted_at|paid_at|ready_at|rejection_kind|cancelled_by|status)\b/g, "o.$1")}
         FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE o.paid_at IS NOT NULL AND o.paid_at > now() - make_interval(days => $1) GROUP BY o.vendor_id, v.name, v.slug, v.is_test_vendor`, [c.days]));
    let items = rows.map((r) => ({ vendor: { id: r.vendor_id, name: r.name, slug: r.slug, isTestVendor: r.is_test_vendor }, ...dto(r, c) }));
    if (q.below) items = items.filter((i) => i.belowLevel);
    items.sort((a, b) => (a.reliabilityPercent ?? 101) - (b.reliabilityPercent ?? 101) || b.paidOrders - a.paidOrders);
    return { items: items.slice(q.skip, q.skip + q.limit), total: items.length };
  },

  /** Daily job: tell administrators (and, if switched on, the vendor) about stores below the level. One alert per vendor per week. */
  async runAlerts(): Promise<{ checked: number; alerted: number }> {
    if ((await PlatformSettingService.value("vendors.reliability_alerts")) !== true) return { checked: 0, alerted: 0 };
    const db = await getDataSource();
    // The cron ticks every few minutes; the check itself runs at most twice a day.
    const last = rowsOf<{ ok_at: Date | null }>(await db.query(`SELECT ok_at FROM paystack_sync_state WHERE key = 'reliability'`))[0]?.ok_at;
    if (last && Date.now() - new Date(last).getTime() < 12 * 3_600_000) return { checked: 0, alerted: 0 };
    await db.query(`INSERT INTO paystack_sync_state (key, ok_at) VALUES ('reliability', now()) ON CONFLICT (key) DO UPDATE SET ok_at = now()`);
    const { items } = await this.adminList({ below: true, page: 1, limit: 200, skip: 0 });
    const week = Math.floor(Date.now() / (7 * 86_400_000));
    const toVendor = (await PlatformSettingService.value("vendors.reliability_notify_vendor")) === true;
    let alerted = 0;
    for (const i of items) {
      if (i.vendor.isTestVendor) continue;
      await db.transaction(async (m) => {
        const body = `${i.vendor.name}: ${i.reliabilityPercent}% of ${i.paidOrders} paid orders in ${i.periodDays} days went through (level ${i.levelPercent}%). Did not answer in time: ${i.timedOut}, rejected: ${i.rejected}, cancelled by the store: ${i.cancelledByVendor}.`;
        const res = await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.VENDORS_VIEW]), title: `Vendor reliability: ${i.vendor.name}`, body,
          url: `/admin/vendors/${i.vendor.id}`, dedupeKey: `reliability:${i.vendor.id}:${week}`, data: { vendorId: i.vendor.id } });
        if (res.inApp > 0) alerted += 1;
        if (toVendor) await notify(m, { type: NotificationType.VENDOR_RELIABILITY, userIds: await vendorMemberIds(m, i.vendor.id), vendorId: i.vendor.id, title: "Too many orders are failing",
          body: `${i.timedOut + i.rejected + i.cancelledByVendor} of your last ${i.paidOrders} paid orders were not answered in time, rejected or cancelled. Customers get refunds and may not come back. Pause new orders when you are too busy.`,
          url: "/vendor/analytics", dedupeKey: `reliability-v:${i.vendor.id}:${week}`, push: false });
      });
    }
    dispatchAfterCommit();
    return { checked: items.length, alerted };
  },
};
