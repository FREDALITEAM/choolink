"use client";

import { useState } from "react";
import { Download, Info } from "lucide-react";
import { StatCard } from "@/components/shared/StatCard";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Popover } from "@/components/ui/Popover";
import { BFF_BASE, buildQuery } from "@/lib/api/client";
import type { AnalyticsPeriod, VendorAnalyticsDto } from "@/lib/api/types/vendor";
import { formatDate } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas } from "@/lib/format/money";

function displayGhs(value: string | null | undefined) {
  return value == null || value.trim() === "" ? "-" : formatGhs(value);
}
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useVendorAnalytics, type AnalyticsRange } from "../hooks";

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last30", label: "Last 30 days" },
  { value: "custom", label: "Custom" },
];

type Money = VendorAnalyticsDto["money"];

/** Wording follows the definitions at the top of the backend's analytics.service.ts. */
const KPIS: { key: keyof Omit<Money, "notes" | "payouts">; label: string; definition: string }[] = [
  {
    key: "grossSalesGhs",
    label: "Sales",
    definition: "Orders that stand in this period. Rejected, timed-out, cancelled and refunded orders are not included.",
  },
  {
    key: "commissionGhs",
    label: "ChooLink commission",
    definition: "ChooLink's commission on sales that stand.",
  },
  {
    key: "netEarningsGhs",
    label: "Your earnings",
    definition: "Sales minus ChooLink commission.",
  },
  {
    key: "refundsGhs",
    label: "Refunded / not completed",
    definition: "The food amount of orders that did not stand. Customer fees are not included.",
  },
];

const dayIso = (date: string, addDays = 0) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
};

function Definition({ label, text }: { label: string; text: string }) {
  return (
    <Popover
      label={`What ${label} means`}
      align="end"
      trigger={
        <button
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <Info size={18} strokeWidth={1.75} aria-hidden />
          <span className="sr-only">What {label} means</span>
        </button>
      }
    >
      <p className="text-[15px] leading-[22px]">{text}</p>
    </Popover>
  );
}

export function AnalyticsView() {
  const { active } = useVendor();
  const [period, setPeriod] = useState<AnalyticsPeriod>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const customReady = Boolean(from && to && to >= from);
  const range: AnalyticsRange =
    period === "custom"
      ? customReady
        ? { period, from: dayIso(from), to: dayIso(to, 1) }
        : { period }
      : { period };
  const query = useVendorAnalytics(active.id, range, period !== "custom" || customReady);
  const data = query.data;
  const csvHref = `${BFF_BASE}/vendor/analytics/orders.csv${buildQuery({ period: range.period, from: range.from, to: range.to })}`;

  return (
    <div className="flex flex-col gap-5">
      <VendorPageHeader
        title="Analytics"
        description="Understand your sales, settlements, and best-performing meals over time."
        action={active.role === "OWNER" && (period !== "custom" || customReady) ? (
          <Button asChild variant="outline">
            <a
              href={csvHref}
              download
              className="border-white/60 bg-transparent text-white hover:bg-white/10"
            >
              <Download size={18} strokeWidth={1.75} aria-hidden />
              Download orders (CSV)
            </a>
          </Button>
        ) : undefined}
      />

      <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-2 rounded-xl border border-line bg-white p-2 shadow-card">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={period === p.value}
            onClick={() => setPeriod(p.value)}
            className={cn(
              "h-11 rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              period === p.value
                ? "border-navy bg-navy text-white"
                : "border-line bg-white text-navy hover:bg-navy-50",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {period === "custom" ? (
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="From">
            {(c) => (
              <Input {...c} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            )}
          </FormField>
          <FormField
            label="To"
            error={from && to && to < from ? "Choose a day on or after the start." : undefined}
          >
            {(c) => <Input {...c} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
          </FormField>
        </div>
      ) : null}

      {period === "custom" && !customReady ? (
        <p className="text-[15px] text-ink-muted">Choose the first and last day.</p>
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          {data ? (
            <div className="flex flex-wrap items-center gap-1 text-[15px] text-ink-muted">
              <span>
                {formatDate(data.period.from)} to{" "}
                {formatDate(new Date(new Date(data.period.to).getTime() - 1))} · {data.orders.total}{" "}
                paid order{data.orders.total === 1 ? "" : "s"} ({data.orders.completed} completed,{" "}
                {data.orders.pending} in progress, {data.orders.rejectedOrCancelled} rejected or
                cancelled)
              </span>
              <Definition label="settlement" text={data.money.notes} />
            </div>
          ) : null}
          <div aria-busy={query.isFetching} className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {KPIS.map((kpi) => (
              <div key={kpi.key} className="relative">
                <StatCard
                  label={kpi.label}
                  value={
                    data
                      ? kpi.key === "refundsGhs"
                        ? `${data.money.refundedOrders} order${data.money.refundedOrders === 1 ? "" : "s"}, ${displayGhs(data.money.refundsGhs)}`
                        : displayGhs(data.money[kpi.key] as string)
                      : undefined
                  }
                  loading={!data}
                  className={cn(
                    "h-full pr-10",
                    kpi.key === "grossSalesGhs" && "border-gold/30 bg-gold-100/50",
                    kpi.key === "netEarningsGhs" && "border-success/20 bg-success-50",
                    kpi.key === "owedToChooLinkNowGhs" &&
                      "border-warning/20 bg-warning-50",
                  )}
                />
                <div className="absolute top-1 right-1">
                  <Definition label={kpi.label} text={kpi.definition} />
                </div>
              </div>
            ))}
          </div>
          {data && (ghsToPesewas(data.money.owedToChooLinkNowGhs) ?? 0) > 0 ? (
            <Card className="border-warning/20 bg-warning-50 p-4 md:p-5">
              <p className="text-[13px] font-bold tracking-wide text-ink-muted uppercase">
                You owe ChooLink
              </p>
              <p className="mt-1 text-[24px] font-extrabold text-navy tabular-nums">
                {displayGhs(data.money.owedToChooLinkNowGhs)}
              </p>
            </Card>
          ) : null}
          {data && data.money.recoveredFromPaymentsGhs !== "0.00" ? (
            <p className="text-[15px] text-ink-muted">
              {formatGhs(data.money.recoveredFromPaymentsGhs)} was taken from your payments in this
              period to cover earlier refunds.
            </p>
          ) : null}

          <Card className="flex flex-col gap-3 p-4 md:p-5">
            <h2 className="text-[18px] leading-6 font-bold text-navy">Best-sellers</h2>
            {!data ? null : data.bestSellers.length === 0 ? (
              <EmptyState
                title="No best-sellers yet"
                description="A meal shows here once it has at least 3 orders in the period."
              />
            ) : (
              <ol className="flex flex-col divide-y divide-line">
                {data.bestSellers.map((meal, index) => (
                  <li key={meal.mealId} className="flex items-center gap-3 py-3">
                    <span className="w-6 text-[15px] font-bold text-ink-muted tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-navy">
                      {meal.mealName}
                    </span>
                    <span className="text-right text-[13px] leading-[18px] text-ink-muted tabular-nums">
                      {meal.quantity} sold · {meal.orders} orders
                      <span className="block text-[15px] font-semibold text-ink">
                        {formatGhs(meal.revenueGhs)}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          {data && data.lowerSellers.length > 0 ? (
            <Card className="flex flex-col gap-3 p-4 md:p-5">
              <h2 className="text-[18px] leading-6 font-bold text-navy">Selling least</h2>
              <ul className="flex flex-col divide-y divide-line">
                {data.lowerSellers.map((meal) => (
                  <li key={meal.mealId} className="flex justify-between gap-3 py-2 text-[15px]">
                    <span>{meal.mealName}</span>
                    <span className="text-ink-muted tabular-nums">{meal.quantity} sold</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
