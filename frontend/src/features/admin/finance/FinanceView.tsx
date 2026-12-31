"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleDollarSign } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import type {
  FinanceHealth,
  FinanceMonthlyDto,
  FinancePeriodDto,
  FinanceSummaryDto,
} from "@/lib/api/types/finance";
import { addGhs, formatGhs, ghsToPesewas } from "@/lib/format/money";
import { useAdminGet } from "../data";
import { AdminPage } from "../ui";

const HEALTH: Record<FinanceHealth, { label: string; classes: string }> = {
  GREEN: { label: "Healthy", classes: "border-success/20 bg-success-50 text-success-700" },
  AMBER: { label: "Low", classes: "border-warning/30 bg-warning-50 text-warning" },
  RED: { label: "Negative", classes: "border-danger/20 bg-danger-50 text-danger" },
};

function Health({ health }: { health: FinanceHealth }) {
  const item = HEALTH[health];
  return <Badge tone={health === "GREEN" ? "success" : health === "AMBER" ? "warning" : "danger"}>{item.label}</Badge>;
}

function splitPercent(value: string, total: string): number {
  const amountPesewas = ghsToPesewas(value) ?? 0;
  const totalPesewas = ghsToPesewas(total) ?? 0;
  if (amountPesewas <= 0 || totalPesewas <= 0) return 0;
  return Math.min(100, Math.floor((amountPesewas * 100) / totalPesewas));
}

function SplitBar({ period }: { period: FinancePeriodDto }) {
  const values = [
    { name: "Vendors", amount: period.revenue.vendorShareGhs, color: "bg-navy" },
    { name: "ChooLink", amount: period.revenue.adminRevenueGhs, color: "bg-gold" },
    { name: "Paystack fees", amount: period.revenue.paystackFeesGhs, color: "bg-[#90A4B8]" },
  ];
  const splitTotal = addGhs(...values.map((value) => value.amount));
  const segments = values.map((value) => ({ ...value, width: splitPercent(value.amount, splitTotal) }));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold text-ink-muted">Revenue split</p>
      <div className="flex h-3 overflow-hidden rounded-full bg-navy-100" role="img" aria-label={segments.map((s) => `${s.name} ${s.width}%`).join(", ")}>
        {segments.map((segment) => (
          <span key={segment.name} className={segment.color} style={{ width: `${segment.width}%` }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-muted">
        {segments.map((segment) => (
          <li key={segment.name} className="inline-flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${segment.color}`} aria-hidden />
            {segment.name}: {formatGhs(segment.amount)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PeriodSummary({ period }: { period: FinancePeriodDto }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Total revenue", period.revenue.totalGhs, "Everyone"],
          ["Vendors’ share", period.revenue.vendorShareGhs, "Vendors"],
          ["ChooLink revenue", period.revenue.adminRevenueGhs, "Platform"],
          ["Approved expenses", period.expenses.totalGhs, "Expenses"],
        ].map(([label, value, caption]) => (
          <Card key={label} className="flex min-w-0 flex-col gap-1.5 p-4">
            <p className="text-[12px] font-semibold text-ink-muted">{label}</p>
            <p className="break-words text-[20px] leading-6 font-extrabold tabular-nums text-navy">{formatGhs(value)}</p>
            <p className="text-[11px] text-ink-muted">{caption}</p>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <h2 className="text-[17px] font-bold text-navy">Revenue details</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            {[
              ["Sales", period.revenue.salesGhs],
              ["Commission", period.revenue.commissionGhs],
              ["Service fees", period.revenue.serviceFeesGhs],
              ["Paystack fees", period.revenue.paystackFeesGhs],
              ["Paid orders", period.revenue.paidOrders.toLocaleString()],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="font-medium text-ink-muted">{label}</dt>
                <dd className="mt-0.5 font-bold tabular-nums text-ink">{label === "Paid orders" ? value : formatGhs(value)}</dd>
              </div>
            ))}
          </dl>
          <SplitBar period={period} />
        </Card>
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <h2 className="text-[17px] font-bold text-navy">Expenses by category</h2>
          {period.expenses.byCategory.length ? (
            <ul className="divide-y divide-line">
              {period.expenses.byCategory.map((item) => (
                <li key={item.category} className="flex justify-between gap-3 py-2.5 text-[13px] first:pt-0">
                  <span className="min-w-0 break-words text-ink">{item.category}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-navy">{formatGhs(item.amountGhs)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[13px] text-ink-muted">No approved expenses in this period.</p>}
          <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3">
            <span className="font-semibold text-ink">Net</span>
            <span className={`text-[19px] font-extrabold tabular-nums ${period.health === "RED" ? "text-danger" : period.health === "AMBER" ? "text-warning" : "text-success-700"}`}>
              {period.health === "RED" && !period.netGhs.startsWith("-") ? `-${formatGhs(period.netGhs)}` : formatGhs(period.netGhs)}
            </span>
          </div>
          <Health health={period.health} />
        </Card>
      </div>
    </div>
  );
}

function MonthlyTable({ months }: { months: FinanceMonthlyDto["months"] }) {
  if (!months.length) return <Card className="p-4 text-[14px] text-ink-muted">No monthly finance history is available yet.</Card>;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[570px] border-collapse text-left text-[13px]">
          <caption className="sr-only">Monthly revenue, expenses and net</caption>
          <thead className="bg-navy-50 text-[12px] text-ink-muted">
            <tr><th className="px-4 py-3 font-semibold">Month</th><th className="px-4 py-3 text-right font-semibold">Revenue</th><th className="px-4 py-3 text-right font-semibold">Expenses</th><th className="px-4 py-3 text-right font-semibold">Net</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {months.map((month) => (
              <tr key={month.month}>
                <th scope="row" className="px-4 py-3 font-semibold text-navy">{month.month}</th>
                <td className="px-4 py-3 text-right tabular-nums">{formatGhs(month.revenueGhs)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatGhs(month.expensesGhs)}</td>
                <td className={`px-4 py-3 text-right font-bold tabular-nums ${month.netGhs.startsWith("-") ? "text-danger" : "text-navy"}`}>{formatGhs(month.netGhs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FinanceView() {
  const [period, setPeriod] = useState<"month" | "year" | "all">("month");
  const summary = useAdminGet<FinanceSummaryDto>("admin/finance/summary");
  const monthly = useAdminGet<FinanceMonthlyDto>("admin/finance/monthly", { months: 12 });
  const current = summary.data?.periods[period];
  const remaining = summary.data?.remaining;

  return (
    <AdminPage title="Finance" description="Revenue, approved expenses, and what remains after costs.">
      {summary.isPending ? <Skeleton className="h-40 rounded-2xl" /> : summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} />
      ) : remaining ? (
        <Card className={`relative isolate overflow-hidden border p-5 shadow-raised sm:p-7 ${HEALTH[remaining.health].classes}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="grid size-11 place-items-center rounded-xl bg-white/70"><CircleDollarSign size={23} aria-hidden /></span>
              <div>
                <p className="text-[13px] font-bold">Remaining since {remaining.since}</p>
                <p className="mt-1 text-[32px] leading-9 font-extrabold tabular-nums">{formatGhs(remaining.ghs)}</p>
                <p className="mt-2 max-w-2xl text-[13px] leading-5 opacity-85">{remaining.note}</p>
              </div>
            </div>
            <Health health={remaining.health} />
          </div>
          <p className="mt-4 border-t border-current/10 pt-3 text-[12px] font-semibold">
            Turns amber below {formatGhs(summary.data.safetyThresholdGhs)}
          </p>
        </Card>
      ) : null}

      {summary.data ? (
        <>
          {summary.data.pendingExpenses.count > 0 ? (
            <Link href="/admin/expenses?status=PENDING" className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none ${summary.data.pendingExpenses.awaitingYourVote > 0 ? "border-warning/40 bg-warning-50" : "border-line bg-white"}`}>
              <span className="text-[14px] font-semibold text-navy">
                {summary.data.pendingExpenses.count} expenses ({formatGhs(summary.data.pendingExpenses.amountGhs)}) waiting for approval
                {summary.data.pendingExpenses.awaitingYourVote > 0 ? <span className="mt-1 block text-[12px] font-bold text-warning">Your vote is needed on {summary.data.pendingExpenses.awaitingYourVote}</span> : null}
              </span>
              <span className="inline-flex items-center gap-1 text-[13px] font-bold text-navy">Review <ArrowRight size={16} aria-hidden /></span>
            </Link>
          ) : null}
          <div role="tablist" aria-label="Finance period" className="flex rounded-xl bg-navy-50 p-1">
            {([
              ["month", "This month"],
              ["year", "This year"],
              ["all", "All time"],
            ] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={period === key} onClick={() => setPeriod(key)} className={`min-h-11 flex-1 rounded-lg px-2 text-[13px] font-semibold sm:text-[14px] ${period === key ? "bg-white text-navy shadow-sm" : "text-ink-muted hover:text-navy"}`}>
                {label}
              </button>
            ))}
          </div>
          {current ? <PeriodSummary period={current} /> : null}
        </>
      ) : null}

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Monthly history</h2>
          <p className="text-[13px] text-ink-muted">Revenue, approved expenses, and net for the last 12 months.</p>
        </div>
        {monthly.isPending ? <Skeleton className="h-72 rounded-xl" /> : monthly.isError ? (
          <ErrorState error={monthly.error} onRetry={() => void monthly.refetch()} retrying={monthly.isFetching} />
        ) : <MonthlyTable months={monthly.data?.months ?? []} />}
      </section>
    </AdminPage>
  );
}
