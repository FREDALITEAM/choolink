import { respond } from "@/lib/http/response";
import { csvResponse } from "@/lib/http/csv";
import { RateRules } from "@/lib/rateLimit/rules";
import { qs, qsBool, qsDateTime, qsUuid } from "@/lib/validation/validator";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { AuthedContext, VendorContext } from "@/middleware/routes";
import { AnalyticsService, rangeFrom } from "./analytics.service";
import { PayoutsService } from "@/modules/payment/payouts.service";
import { PaystackSyncService } from "@/modules/payment/paystackSync.service";
import { InsightsService } from "@/modules/vendor/insights.service";
import { ReliabilityService } from "@/modules/vendor/reliability.service";
import { paginationFrom, buildPaginationMeta } from "@/lib/http/pagination";

const range = (q: URLSearchParams) => rangeFrom(qs(q, "period", 10), qsDateTime(q, "from"), qsDateTime(q, "to"));
const stamp = (d: Date) => d.toISOString().slice(0, 10);

export const AnalyticsController = {
  async vendor(ctx: VendorContext) { return respond.ok(await AnalyticsService.vendor(ctx.actor.vendor.vendorId, range(ctx.query))); },
  async vendorOrdersCsv(ctx: VendorContext) {
    ctx.limit(RateRules.EXPORT);
    const r = range(ctx.query);
    const csv = await AnalyticsService.ordersCsv(ctx.actor.vendor.vendorId, r);
    await writeAuditLog({ actorUserId: ctx.actor.userId, vendorId: ctx.actor.vendor.vendorId, category: AuditCategory.PLATFORM, action: AuditAction.REPORT_EXPORTED, summary: `Vendor orders ${stamp(r.from)}..${stamp(r.to)}`, meta: ctx.meta });
    return csvResponse(`choolink-orders-${ctx.actor.vendor.slug}-${stamp(r.from)}.csv`, csv);
  },
  /** The store's real payout statuses, as reported by Paystack (?period=…, same as analytics). */
  async vendorPayouts(ctx: VendorContext) { const r = range(ctx.query); return respond.ok(await PayoutsService.forVendor(ctx.actor.vendor.vendorId, r.from, r.to)); },
  async adminVendorPayouts(ctx: AuthedContext) { const r = range(ctx.query); return respond.ok(await PayoutsService.forVendor(ctx.id(), r.from, r.to)); },
  async vendorInsights(ctx: VendorContext) { return respond.ok(await InsightsService.forVendor(ctx.actor.vendor.vendorId, range(ctx.query))); },
  async vendorReliability(ctx: VendorContext) { return respond.ok(await ReliabilityService.forVendor(ctx.actor.vendor.vendorId, Number(qs(ctx.query, "days", 3)) || undefined)); },
  async adminVendorReliability(ctx: AuthedContext) { return respond.ok(await ReliabilityService.adminForVendor(ctx.id(), Number(qs(ctx.query, "days", 3)) || undefined)); },
  async adminReliability(ctx: AuthedContext) {
    const p = paginationFrom(ctx.query);
    const r = await ReliabilityService.adminList({ ...p, below: qsBool(ctx.query, "below") });
    return respond.list(r.items, buildPaginationMeta(r.total, p.page, p.limit));
  },
  async adminPayouts(_ctx: AuthedContext) { return respond.ok(await PayoutsService.adminOverview()); },
  /** Refresh the copy of Paystack's payouts now (normally done every 15 minutes by the cron job). */
  async adminPayoutsSync(_ctx: AuthedContext) { return respond.ok(await PaystackSyncService.run({ force: true }), "Paystack payouts refreshed"); },
  async platform(ctx: AuthedContext) { return respond.ok(await AnalyticsService.platform(range(ctx.query))); },
  /** Vendors who owe after refunds, held stores first (?onHold=true, ?overdue=true, ?vendorId=). */
  async vendorBalances(ctx: AuthedContext) {
    return respond.ok(await VendorDebtService.adminList({ onHold: qsBool(ctx.query, "onHold") === true, overdue: qsBool(ctx.query, "overdue") === true, vendorId: qsUuid(ctx.query, "vendorId") }));
  },
  async adminVendorAnalytics(ctx: AuthedContext) { return respond.ok(await AnalyticsService.vendor(ctx.id(), range(ctx.query))); },
  async ordersCsv(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPORT);
    const r = range(ctx.query);
    const csv = await AnalyticsService.ordersCsv(null, r);
    await writeAuditLog({ actorUserId: ctx.actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.REPORT_EXPORTED, summary: `All orders ${stamp(r.from)}..${stamp(r.to)}`, meta: ctx.meta });
    return csvResponse(`choolink-orders-${stamp(r.from)}.csv`, csv);
  },
  async commissionCsv(ctx: AuthedContext) {
    ctx.limit(RateRules.EXPORT);
    const r = range(ctx.query);
    const csv = await AnalyticsService.commissionCsv(r);
    await writeAuditLog({ actorUserId: ctx.actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.REPORT_EXPORTED, summary: `Commission summary ${stamp(r.from)}..${stamp(r.to)}`, meta: ctx.meta });
    return csvResponse(`choolink-commission-${stamp(r.from)}.csv`, csv);
  },
};
