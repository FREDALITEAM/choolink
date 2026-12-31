import { getDataSource } from "@/database/data-source";
import { ghsToPesewas, pesewasToGhs, rowsOf } from "@/lib/money/money";
import { Errors } from "@/lib/errors/errors";
import { Permission } from "@/lib/auth/permissions";
import type { Actor } from "@/lib/auth/actor";
import { isSuperAdmin } from "@/lib/auth/superAdmins";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { AnalyticsService, platformMoney, rangeFrom, type Range } from "@/modules/analytics/analytics.service";
import { ExpenseService } from "./expense.service";

const ghs = (p: number) => pesewasToGhs(p);
const dayStr = (d: Date) => d.toISOString().slice(0, 10);

export type Health = "GREEN" | "AMBER" | "RED";
/** Green when there is money left, amber when it is below the safety line the super administrators set, red when it is below zero. */
export const healthOf = (netPesewas: number, thresholdPesewas: number): Health => (netPesewas < 0 ? "RED" : netPesewas < thresholdPesewas ? "AMBER" : "GREEN");

async function expensesIn(from: Date, to: Date) {
  const db = await getDataSource();
  const rows = rowsOf<{ category: string; total: string }>(await db.query(
    `SELECT category, sum(CASE WHEN kind = 'EXPENSE' THEN amount_pesewas ELSE -amount_pesewas END)::text AS total FROM expenses
      WHERE status = 'APPROVED' AND incurred_on >= $1::date AND incurred_on < $2::date GROUP BY category HAVING sum(CASE WHEN kind = 'EXPENSE' THEN amount_pesewas ELSE -amount_pesewas END) <> 0 ORDER BY 2 DESC`,
    [dayStr(from), dayStr(to)]));
  const byCategory = rows.map((r) => ({ category: r.category, pesewas: Number(r.total) }));
  return { total: byCategory.reduce((s, r) => s + r.pesewas, 0), byCategory };
}

/**
 * One period's figures, all from the same sources as the analytics screens:
 *  total       = what customers paid for sales that stand, net of service fees given back (food + delivery + service fee)
 *  vendorShare = sales that stand minus ChooLink's commission (what the stores earned)
 *  adminRevenue= commission + service fees kept − Paystack fees (ChooLink's real income)
 *  total = vendorShare + adminRevenue + Paystack fees, always.
 */
export async function periodFigures(r: Range, thresholdPesewas: number) {
  const [m, ex] = await Promise.all([platformMoney(r), expensesIn(r.from, r.to)]);
  const serviceFeesNet = m.serviceFees - m.serviceFeesReversed;
  const adminRevenue = m.commission + serviceFeesNet - m.providerFees;
  const net = adminRevenue - ex.total;
  return {
    label: r.label, from: r.from, to: r.to,
    revenue: {
      totalGhs: ghs(m.gross + serviceFeesNet), salesGhs: ghs(m.gross), vendorShareGhs: ghs(m.gross - m.commission), adminRevenueGhs: ghs(adminRevenue),
      commissionGhs: ghs(m.commission), serviceFeesGhs: ghs(serviceFeesNet), paystackFeesGhs: ghs(m.providerFees), paidOrders: m.standingOrders,
    },
    expenses: { totalGhs: ghs(ex.total), byCategory: ex.byCategory.map((c) => ({ category: c.category, amountGhs: ghs(c.pesewas) })) },
    netGhs: ghs(net), health: healthOf(net, thresholdPesewas),
    _raw: { total: m.gross + serviceFeesNet, vendorShare: m.gross - m.commission, adminRevenue, expenses: ex.total, net },
  };
}
const strip = <T extends { _raw: unknown }>(p: T) => { const { _raw, ...rest } = p; void _raw; return rest; };

async function allTimeRange(trackingFrom: string | null): Promise<Range> {
  const db = await getDataSource();
  const tomorrow = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1));
  if (trackingFrom) return { from: new Date(`${trackingFrom}T00:00:00Z`), to: tomorrow, label: `since ${trackingFrom}` };
  const first = rowsOf<{ d: Date | null }>(await db.query(`SELECT min(paid_at) AS d FROM orders WHERE paid_at IS NOT NULL`))[0].d;
  const start = first ? new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate())) : new Date(tomorrow.getTime() - 86_400_000);
  return { from: start, to: tomorrow, label: "all time" };
}

export const FinanceService = {
  /** Revenue split (everyone / vendors / ChooLink), approved expenses, and what is left, for this month, this year and all time. */
  async summary(actor: Actor) {
    const [threshold, trackingFrom] = await Promise.all([PlatformSettingService.value("finance.safety_threshold_ghs"), PlatformSettingService.value("finance.tracking_from")]);
    const t = ghsToPesewas(threshold as number);
    const now = new Date();
    const month = rangeFrom("month");
    const year: Range = { from: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)), to: new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1)), label: "this year" };
    const [m, y, all, pending] = await Promise.all([periodFigures(month, t), periodFigures(year, t), allTimeRange(trackingFrom as string | null).then((r) => periodFigures(r, t)), ExpenseService.pendingStats(actor.userId)]);
    return {
      trackingFrom: trackingFrom ?? null, safetyThresholdGhs: ghs(t), generatedAt: now,
      remaining: { ghs: all.netGhs, health: all.health, since: dayStr(all.from), note: "ChooLink's revenue since tracking started, minus approved expenses. Pending expenses are not included." },
      periods: { month: strip(m), year: strip(y), all: strip(all) },
      pendingExpenses: { count: pending.count, totalGhs: ghs(pending.totalPesewas), awaitingYourVote: isSuperAdmin(actor) ? pending.awaitingMe : 0 },
    };
  },

  /** Month by month: revenue, expenses and net, for the last N months (oldest first). */
  async monthly(months: number) {
    if (!Number.isInteger(months) || months < 1 || months > 24) throw Errors.validation([{ field: "months", message: "months must be from 1 to 24" }]);
    const t = ghsToPesewas((await PlatformSettingService.value("finance.safety_threshold_ghs")) as number);
    const now = new Date(); const out = [];
    for (let i = months - 1; i >= 0; i--) {
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
      const p = await periodFigures({ from, to, label: dayStr(from).slice(0, 7) }, t);
      out.push({ month: dayStr(from).slice(0, 7), totalGhs: p.revenue.totalGhs, vendorShareGhs: p.revenue.vendorShareGhs, adminRevenueGhs: p.revenue.adminRevenueGhs, expensesGhs: p.expenses.totalGhs, netGhs: p.netGhs, health: p.health });
    }
    return out;
  },

  /** The cleaned-up admin home: the headline figures, what needs a person, and where the money stands. */
  async overview(actor: Actor, period: string | undefined) {
    const has = (p: string) => actor.permissions.has(p);
    const db = await getDataSource();
    const r = rangeFrom(period);
    const [threshold, trackingFrom] = await Promise.all([PlatformSettingService.value("finance.safety_threshold_ghs"), PlatformSettingService.value("finance.tracking_from")]);
    const t = ghsToPesewas(threshold as number);
    const canMoney = has(Permission.FINANCE_VIEW) || has(Permission.ANALYTICS_VIEW);
    const [cur, all, pending, balances] = await Promise.all([
      canMoney ? periodFigures(r, t) : null, canMoney ? allTimeRange(trackingFrom as string | null).then((x) => periodFigures(x, t)) : null,
      has(Permission.FINANCE_VIEW) ? ExpenseService.pendingStats(actor.userId) : null, has(Permission.PAYMENTS_VIEW) ? AnalyticsService.vendorBalances() : [],
    ]);
    const c = async (sql: string, args: unknown[] = []) => rowsOf<{ n: number; total?: string }>(await db.query(sql, args))[0];
    const items: { key: string; label: string; count: number; severity: "high" | "normal" | "info"; href: string; amountGhs?: string }[] = [];
    const push = (key: string, label: string, count: number, severity: "high" | "normal" | "info", href: string, amountGhs?: string) => { if (count > 0) items.push({ key, label, count, severity, href, ...(amountGhs ? { amountGhs } : {}) }); };

    let refundsPendingPesewas = 0;
    if (has(Permission.PAYMENTS_VIEW)) {
      const a = await c(`SELECT count(*)::int AS n, COALESCE(sum(amount_pesewas),0)::text AS total FROM refunds WHERE status = 'PENDING_APPROVAL'`);
      refundsPendingPesewas = Number(a.total);
      push("refunds_to_approve", "Refunds waiting for approval", a.n, "high", "/admin/refunds?status=PENDING_APPROVAL", ghs(refundsPendingPesewas));
      push("refunds_failed", "Refunds that failed or need attention", (await c(`SELECT count(*)::int AS n FROM refunds WHERE status IN ('FAILED','NEEDS_ATTENTION')`)).n, "high", "/admin/refunds?status=NEEDS_ATTENTION");
      push("vendors_owing", "Stores that owe ChooLink money", balances.length, "normal", "/admin/payments/vendor-balances");
      push("paystack_sync", "Paystack figures could not refresh", (await c(`SELECT count(*)::int AS n FROM paystack_sync_state WHERE key NOT IN ('purge','reliability') AND error IS NOT NULL`)).n, "high", "/admin/payouts");
    }
    if (pending) {
      push("expenses_awaiting_me", "Expenses waiting for your vote", isSuperAdmin(actor) ? pending.awaitingMe : 0, "high", "/admin/expenses?awaitingMe=true");
      push("expenses_pending", "Expenses waiting for approval", isSuperAdmin(actor) ? Math.max(0, pending.count - pending.awaitingMe) : pending.count, "normal", "/admin/expenses?status=PENDING", ghs(pending.totalPesewas));
    }
    if (isSuperAdmin(actor)) push("setting_changes", "Setting changes waiting for your approval", (await c(`SELECT count(*)::int AS n FROM setting_change_requests WHERE status = 'PENDING' AND expires_at > now() AND requested_by_user_id <> $1`, [actor.userId])).n, "high", "/admin/settings");
    if (has(Permission.VENDORS_VIEW)) push("vendor_applications", "Store applications to review", (await c(`SELECT count(*)::int AS n FROM vendors WHERE status = 'PENDING_REVIEW'`)).n, "normal", "/admin/vendors?status=PENDING_REVIEW");
    if (has(Permission.ORDERS_VIEW)) push("support_cases", "Open customer reports", (await c(`SELECT count(*)::int AS n FROM support_cases WHERE status IN ('OPEN','IN_REVIEW')`)).n, "normal", "/admin/support/cases?status=open");
    if (has(Permission.MESSAGES_SEND)) push("messages_sending", "Messages still sending", (await c(`SELECT count(*)::int AS n FROM message_campaigns WHERE status = 'SENDING'`)).n, "info", "/admin/messages");
    const rank = { high: 0, normal: 1, info: 2 } as const;
    items.sort((a, b) => rank[a.severity] - rank[b.severity]);

    const owed = balances.reduce((s, b) => s + ghsToPesewas(b.owedGhs), 0);
    return {
      period: { label: r.label, from: r.from, to: r.to },
      headline: cur && all ? {
        totalSalesGhs: cur.revenue.totalGhs, vendorShareGhs: cur.revenue.vendorShareGhs, adminRevenueGhs: cur.revenue.adminRevenueGhs, expensesGhs: cur.expenses.totalGhs, netGhs: cur.netGhs, netHealth: cur.health, paidOrders: cur.revenue.paidOrders,
        remaining: { ghs: all.netGhs, health: all.health, since: dayStr(all.from) },
      } : null,
      attention: items,
      moneyPosition: canMoney ? {
        owedByStoresGhs: ghs(owed), refundsAwaitingApprovalGhs: ghs(refundsPendingPesewas), pendingExpensesGhs: ghs(pending?.totalPesewas ?? 0),
        note: "Money stores owe ChooLink after refunds, refunds not yet approved, and expenses not yet approved. None of these are counted in the figures above.",
      } : null,
    };
  },
};
