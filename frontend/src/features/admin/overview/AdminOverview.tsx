"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CircleDollarSign, Wallet } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { AdminOverviewDto, FinanceHealth } from "@/lib/api/types/finance";
import { formatGhs } from "@/lib/format/money";
import { useAdmin } from "../AdminContext";
import { useAdminGet } from "../data";
import { AdminPage } from "../ui";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last30", label: "Last 30 days" },
] as const;

const HEALTH: Record<FinanceHealth, { label: string; classes: string }> = {
  GREEN: { label: "Healthy", classes: "border-success/20 bg-success-50 text-success-700" },
  AMBER: { label: "Low", classes: "border-warning/30 bg-warning-50 text-warning" },
  RED: { label: "Negative", classes: "border-danger/20 bg-danger-50 text-danger" },
};

const KNOWN_ADMIN_ROUTES = [
  "/admin/expenses",
  "/admin/refunds",
  "/admin/payments",
  "/admin/vendors",
  "/admin/orders",
  "/admin/settings",
  "/admin/community",
  "/admin/users",
  "/admin/payouts",
  "/admin/finance",
];

function internalHref(href?: string | null): string | null {
  if (!href || !href.startsWith("/admin/")) return null;
  const path = href.split("?")[0];
  return KNOWN_ADMIN_ROUTES.some((route) => path === route || path.startsWith(`${route}/`))
    ? href
    : null;
}

function HealthBadge({ health }: { health?: FinanceHealth }) {
  if (!health || !HEALTH[health]) return null;
  const info = HEALTH[health];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-bold ${info.classes}`}>
      <span className="size-2 rounded-full bg-current" aria-hidden />
      {info.label}
    </span>
  );
}

function MetricCard({
  label,
  value,
  health,
  caption,
  prominent = false,
}: {
  label: string;
  value: string | number;
  health?: FinanceHealth;
  caption?: string;
  prominent?: boolean;
}) {
  const color = health === "GREEN" ? "text-success-700" : health === "AMBER" ? "text-warning" : health === "RED" ? "text-danger" : "text-navy";
  return (
    <Card className={`flex min-w-0 flex-col gap-2 p-4 ${prominent ? "border-navy/15 bg-gradient-to-br from-white to-navy-50/70 shadow-raised" : ""}`}>
      <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</p>
      <p className={`break-words text-[23px] leading-7 font-extrabold tabular-nums ${color}`}>
        {typeof value === "number" ? value.toLocaleString() : value}
      </p>
      {health ? <HealthBadge health={health} /> : caption ? <p className="text-[12px] leading-4 text-ink-muted">{caption}</p> : null}
    </Card>
  );
}

function OverviewSections({ data }: { data: AdminOverviewDto }) {
  const headline = data.headline;
  const metrics: { key: keyof typeof headline; label: string; health?: FinanceHealth; prominent?: boolean }[] = [
    { key: "totalSalesGhs", label: "Total sales" },
    { key: "vendorShareGhs", label: "Vendors’ share" },
    { key: "adminRevenueGhs", label: "ChooLink revenue" },
    { key: "expensesGhs", label: "Expenses" },
    { key: "netGhs", label: "Net", health: headline.netHealth, prominent: true },
    { key: "paidOrders", label: "Paid orders" },
  ];
  const money = data.moneyPosition;

  return (
    <>
      <section aria-labelledby="overview-headline" className="flex flex-col gap-3">
        <h2 id="overview-headline" className="text-[18px] leading-6 font-bold text-navy">At a glance</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {metrics.map(({ key, label, health, prominent }) => {
            const value = headline[key];
            if (value === undefined || value === null) return null;
            return (
              <MetricCard
                key={key}
                label={label}
                value={key === "paidOrders" ? value as number : formatGhs(value as string)}
                health={health}
                prominent={prominent}
              />
            );
          })}
        </div>
        {headline.remaining ? (
          <Card className={`flex flex-wrap items-center justify-between gap-3 border p-4 ${HEALTH[headline.remaining.health].classes}`}>
            <div className="flex items-center gap-3">
              <Wallet size={20} aria-hidden />
              <div>
                <p className="text-[13px] font-semibold">Remaining since {headline.remaining.since}</p>
                <p className="text-[20px] leading-6 font-extrabold tabular-nums">{formatGhs(headline.remaining.ghs)}</p>
              </div>
            </div>
            <HealthBadge health={headline.remaining.health} />
          </Card>
        ) : null}
      </section>

      <section aria-labelledby="overview-attention" className="flex flex-col gap-3">
        <h2 id="overview-attention" className="text-[18px] leading-6 font-bold text-navy">Needs attention</h2>
        {data.attention.length === 0 ? (
          <Card className="flex items-center gap-3 border-success/20 bg-success-50/50 p-4">
            <span className="size-2.5 rounded-full bg-success" aria-hidden />
            <p className="text-[14px] font-semibold text-success-700">Nothing needs your attention.</p>
          </Card>
        ) : (
          <Card className="overflow-hidden p-0">
            <ul className="divide-y divide-line">
              {data.attention.map((row, index) => {
                const href = internalHref(row.href);
                const dot = row.severity === "high" ? "bg-danger" : row.severity === "normal" ? "bg-warning" : "bg-info";
                const body = (
                  <>
                    <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${dot}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-navy">{row.label}</span>
                      <span className="mt-0.5 block text-[12px] text-ink-muted">
                        {row.count.toLocaleString()} {row.count === 1 ? "item" : "items"}
                        {row.amountGhs !== undefined ? ` · ${formatGhs(row.amountGhs)}` : ""}
                      </span>
                    </span>
                    {href ? <ArrowUpRight size={18} className="shrink-0 text-ink-muted" aria-hidden /> : null}
                  </>
                );
                return (
                  <li key={`${row.label}:${index}`}>
                    {href ? (
                      <Link href={href as never} className="flex min-h-14 items-start gap-3 px-4 py-3 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none">
                        {body}
                      </Link>
                    ) : <div className="flex min-h-14 items-start gap-3 px-4 py-3">{body}</div>}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>

      <section aria-labelledby="overview-position" className="flex flex-col gap-3">
        <h2 id="overview-position" className="text-[18px] leading-6 font-bold text-navy">Where the money stands</h2>
        <Card className="flex flex-col gap-4 p-4 md:p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {(money.owedByStoresGhs ?? money.owedByStores) !== undefined ? (
              <div><p className="text-[13px] font-semibold text-ink-muted">Owed by stores</p><p className="mt-1 text-[20px] font-extrabold tabular-nums text-navy">{formatGhs(money.owedByStoresGhs ?? money.owedByStores)}</p></div>
            ) : null}
            {(money.refundsAwaitingApprovalGhs ?? money.refundsAwaitingApproval) !== undefined ? (
              <div><p className="text-[13px] font-semibold text-ink-muted">Refunds awaiting approval</p><p className="mt-1 text-[20px] font-extrabold tabular-nums text-navy">{money.refundsAwaitingApprovalGhs !== undefined ? formatGhs(money.refundsAwaitingApprovalGhs) : String(money.refundsAwaitingApproval)}</p></div>
            ) : null}
            {(money.expensesAwaitingApprovalGhs ?? money.expensesAwaitingApproval) !== undefined ? (
              <div><p className="text-[13px] font-semibold text-ink-muted">Expenses awaiting approval</p><p className="mt-1 text-[20px] font-extrabold tabular-nums text-navy">{money.expensesAwaitingApprovalGhs !== undefined ? formatGhs(money.expensesAwaitingApprovalGhs) : String(money.expensesAwaitingApproval)}</p></div>
            ) : null}
          </div>
          {money.note ? <p className="border-t border-line pt-3 text-[13px] leading-5 text-ink-muted">{money.note}</p> : null}
        </Card>
      </section>
    </>
  );
}

export function AdminOverview() {
  const me = useAdmin();
  const [period, setPeriod] = useState("month");
  const overview = useAdminGet<AdminOverviewDto>("admin/overview", { period });

  return (
    <AdminPage title="Overview" description={`Signed in as ${me.firstName} ${me.lastName}.`}>
      <div role="group" aria-label="Overview period" className="flex flex-wrap gap-2">
        {PERIODS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={period === option.value}
            onClick={() => setPeriod(option.value)}
            className={`min-h-10 rounded-full border px-4 text-[14px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none ${period === option.value ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:bg-navy-50"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {overview.isPending ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-28 rounded-xl" />)}
        </div>
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} retrying={overview.isFetching} />
      ) : overview.data ? (
        <OverviewSections data={overview.data} />
      ) : (
        <Card className="p-4"><CircleDollarSign size={20} aria-hidden /><p>No overview data is available.</p></Card>
      )}
    </AdminPage>
  );
}
