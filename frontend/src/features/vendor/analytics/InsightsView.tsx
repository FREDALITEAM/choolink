"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { BarChart3, Clock3, Lightbulb, PackageSearch, Users } from "lucide-react";
import { StatCard } from "@/components/shared/StatCard";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { useSetting } from "@/lib/config/ConfigProvider";
import type { VendorInsightsDto } from "@/lib/api/types/vendor";
import { formatGhs } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useVendorInsights, type InsightsRange } from "../hooks";

const RANGES: { value: InsightsRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last30", label: "Last 30 days" },
];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function weekdayLabel(value: number | string) {
  if (typeof value === "string" && !/^\d+$/.test(value)) return value;
  const day = Number(value);
  return day >= 1 && day <= 7 ? WEEKDAYS[day - 1] : day === 0 ? "Sunday" : `Day ${value}`;
}

function hourLabel(value: number | string) {
  if (typeof value === "string" && !/^\d+$/.test(value)) return value;
  return `${String(value).padStart(2, "0")}:00`;
}

function mealName(item: { name?: string; mealName?: string; mealId?: string; id?: string }) {
  return item.name ?? item.mealName ?? item.mealId ?? item.id ?? "Meal";
}

function topCustomerName(customer: VendorInsightsDto["customers"]["topRepeat"][number]) {
  if (customer.name) {
    const parts = customer.name.trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[1].replace(/\.$/, "")[0]}.` : parts[0];
  }
  const initial = customer.initial ?? customer.lastInitial;
  return `${customer.firstName ?? "Customer"}${initial ? ` ${initial.replace(/\.$/, "")}.` : ""}`;
}

function BarChart({
  title,
  description,
  values,
}: {
  title: string;
  description: string;
  values: { label: string; value: number }[];
}) {
  const max = Math.max(1, ...values.map((entry) => entry.value));
  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
          <BarChart3 size={19} strokeWidth={1.75} aria-hidden />
        </span>
        <div>
          <h2 className="text-[17px] leading-6 font-bold text-navy">{title}</h2>
          <p className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{description}</p>
        </div>
      </div>
      {values.length === 0 ? (
        <p className="rounded-lg bg-navy-50 px-3 py-3 text-[14px] leading-5 text-ink-muted">
          No orders in this range yet.
        </p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`${title}: ${values.map((item) => `${item.label}, ${item.value} orders`).join("; ")}`}
            className="grid h-36 auto-cols-fr grid-flow-col items-end gap-1 border-b border-line px-1 pt-2"
          >
            {values.map((entry, index) => {
              const height = entry.value > 0 ? Math.max(5, (entry.value / max) * 112) : 0;
              return (
                <div
                  key={`${entry.label}-${index}`}
                  title={`${entry.label}: ${entry.value} orders`}
                  className="flex h-full min-w-0 flex-col items-center justify-end gap-1"
                  aria-hidden="true"
                >
                  <span
                    className={cn(
                      "w-full max-w-6 rounded-t-md bg-gold transition-[height] duration-300",
                      entry.value === max && "bg-navy",
                    )}
                    style={{ height: `${height}px` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex justify-between gap-1 text-[11px] leading-4 text-ink-muted">
            {values.map((entry, index) => (
              <span key={`${entry.label}-tick-${index}`} className="min-w-0 truncate">
                {values.length <= 8 || index % 3 === 0 || index === values.length - 1
                  ? entry.label
                  : ""}
              </span>
            ))}
          </div>
          <ul className="sr-only">
            {values.map((entry, index) => (
              <li key={`${entry.label}-data-${index}`}>
                {entry.label}: {entry.value} orders
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function PatternList({
  title,
  rows,
  label,
}: {
  title: string;
  rows: { hour?: number | string; weekday?: number | string; orders: number }[];
  label: "hour" | "weekday";
}) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h3 className="text-[16px] leading-5 font-bold text-navy">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-[14px] leading-5 text-ink-muted">No clear pattern in this range yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((row, index) => {
            const value = label === "hour" ? row.hour : row.weekday;
            const name =
              value === undefined
                ? "Time not specified"
                : label === "hour"
                  ? hourLabel(value)
                  : weekdayLabel(value);
            return (
              <li
                key={`${name}-${index}`}
                className="flex items-center justify-between gap-3 rounded-lg bg-navy-50 px-3 py-2"
              >
                <span className="font-semibold text-ink">{name}</span>
                <span className="text-[13px] leading-[18px] text-ink-muted">
                  {row.orders} orders
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function InsightsView() {
  const { active } = useVendor();
  const [range, setRange] = useState<InsightsRange>("last30");
  const stockTracking = useSetting("menu.stock_tracking", false);
  const query = useVendorInsights(active.id, range);
  const data = query.data;
  const weekdayChart =
    data?.byWeekday.map((entry) => ({
      label: weekdayLabel(entry.day),
      value: entry.orders,
    })) ?? [];
  const hourChart =
    data?.byHour.map((entry) => ({
      label: hourLabel(entry.hour),
      value: entry.orders,
    })) ?? [];
  const notes = data?.notes ? [data.notes] : [];

  return (
    <div className="flex flex-col gap-5">
      <VendorPageHeader
        title="Insights"
        description="See when customers order, who comes back, and which meals could use a boost."
      />

      <div
        role="radiogroup"
        aria-label="Insights range"
        className="flex flex-wrap gap-2 rounded-xl border border-line bg-white p-2 shadow-card"
      >
        {RANGES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={range === option.value}
            onClick={() => setRange(option.value)}
            className={cn(
              "h-11 rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              range === option.value
                ? "border-navy bg-navy text-white"
                : "border-line bg-white text-navy hover:bg-navy-50",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : data ? (
        <>
          <div aria-busy={query.isFetching} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Orders" value={String(data.summary.orders)} />
            <StatCard label="Sales" value={formatGhs(data.summary.salesGhs)} />
            <StatCard label="Average order" value={formatGhs(data.summary.averageOrderGhs)} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <BarChart title="Orders by hour" description="Ghana local time" values={hourChart} />
            <BarChart
              title="Orders by weekday"
              description="When customers usually order"
              values={weekdayChart}
            />
          </div>

          {data.summary.enoughOrdersForPatterns ? (
            <section aria-labelledby="order-patterns" className="flex flex-col gap-3">
              <div>
                <h2 id="order-patterns" className="text-[18px] leading-6 font-bold text-navy">
                  Ordering patterns
                </h2>
                <p className="mt-1 text-[14px] leading-5 text-ink-muted">
                  Patterns are based on orders in the selected range.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <PatternList title="Busiest hours" rows={data.busiestHours ?? []} label="hour" />
                <PatternList
                  title="Busiest days"
                  rows={(data.busiestDays ?? []).map((day) => ({
                    weekday: day.day,
                    orders: day.orders,
                  }))}
                  label="weekday"
                />
                <div className="flex flex-col gap-2">
                  <PatternList
                    title="Slowest days"
                    rows={(data.slowestDays ?? []).map((day) => ({
                      weekday: day.day,
                      orders: day.orders,
                    }))}
                    label="weekday"
                  />
                  {(data.slowestDays ?? []).map((day, index) => (
                    <Link
                      key={`${day.day}-${index}`}
                      href={"/vendor/deals" as Route}
                      className="inline-flex min-h-10 items-center gap-1 text-[13px] leading-[18px] font-semibold text-navy underline decoration-gold underline-offset-2 hover:decoration-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                    >
                      <Lightbulb size={15} strokeWidth={1.75} aria-hidden />
                      Start a deal for {weekdayLabel(day.day)}
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          ) : (
            <Card className="flex items-start gap-3 border-info/25 bg-info-50 p-4">
              <Clock3
                size={20}
                strokeWidth={1.75}
                aria-hidden
                className="mt-0.5 shrink-0 text-info"
              />
              <p className="text-[14px] leading-5 text-ink">
                Patterns appear after {data.summary.minOrdersForPatterns} orders.
              </p>
            </Card>
          )}

          <section aria-labelledby="customer-insights" className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Users size={20} strokeWidth={1.75} aria-hidden className="text-navy" />
              <h2 id="customer-insights" className="text-[18px] leading-6 font-bold text-navy">
                Customers
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatCard label="Ordered" value={String(data.customers.ordered)} />
              <StatCard label="Repeat customers" value={String(data.customers.repeat)} />
              <StatCard label="Returning" value={String(data.customers.returning)} />
              <StatCard label="New" value={String(data.customers.new)} />
              <StatCard label="Repeat rate" value={`${data.customers.repeatRatePercent}%`} />
            </div>
            {data.customers.topRepeat.length > 0 ? (
              <Card className="p-4">
                <h3 className="font-bold text-navy">Customers who order most often</h3>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {data.customers.topRepeat.map((customer, index) => (
                    <li
                      key={`${topCustomerName(customer)}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-navy-50 px-3 py-2"
                    >
                      <span className="font-semibold text-ink">{topCustomerName(customer)}</span>
                      <span className="text-[13px] leading-[18px] text-ink-muted">
                        {customer.orders} orders
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="flex flex-col gap-3 p-4 md:p-5">
              <div className="flex items-center gap-2">
                <PackageSearch size={20} strokeWidth={1.75} aria-hidden className="text-navy" />
                <h2 className="text-[17px] leading-6 font-bold text-navy">Meals nobody ordered</h2>
              </div>
              {data.neverSold.length === 0 ? (
                <p className="text-[14px] leading-5 text-ink-muted">
                  Every meal on your menu has received an order in this range.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-line">
                  {data.neverSold.map((meal, index) => (
                    <li
                      key={`${meal.mealId ?? meal.id}-${index}`}
                      className="py-2 text-[14px] text-ink"
                    >
                      {mealName(meal)}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {stockTracking ? (
              <Card className="flex flex-col gap-3 p-4 md:p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[17px] leading-6 font-bold text-navy">Low stock</h2>
                  <Link
                    href={"/vendor/menu" as Route}
                    className="text-[13px] font-semibold text-navy underline decoration-gold underline-offset-2"
                  >
                    Manage menu
                  </Link>
                </div>
                {data.lowStock.length === 0 ? (
                  <p className="text-[14px] leading-5 text-ink-muted">
                    No low-stock meals right now.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line">
                    {data.lowStock.map((meal, index) => (
                      <li
                        key={`${meal.mealId ?? meal.id}-${index}`}
                        className="flex items-center justify-between gap-3 py-2"
                      >
                        <span className="truncate text-[14px] font-semibold text-ink">
                          {mealName(meal)}
                        </span>
                        <span className="shrink-0 rounded-full bg-warning-50 px-2 py-1 text-[12px] font-bold text-warning">
                          {meal.stockQuantity} left
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ) : null}
          </div>

          {notes.length > 0 ? (
            <p className="text-[12px] leading-[18px] text-ink-muted">
              {notes.map((note, index) => (
                <span key={index}>
                  {index ? " " : ""}
                  {note}
                </span>
              ))}
            </p>
          ) : null}
        </>
      ) : (
        <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-56 rounded-xl sm:col-span-3" />
        </div>
      )}
    </div>
  );
}
