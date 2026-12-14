"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { ArrowUpRight, Clock3, Landmark, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import type { AnalyticsPeriod, VendorPayoutSettlementDto } from "@/lib/api/types/vendor";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas } from "@/lib/format/money";
import { useVendor } from "../VendorContext";
import { useVendorPayouts, type AnalyticsRange } from "../hooks";

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last30", label: "Last 30 days" },
  { value: "custom", label: "Custom" },
];

const dayIso = (date: string, addDays = 0) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
};

function displayGhs(value: string | null | undefined) {
  return value == null || value.trim() === "" ? "-" : formatGhs(value);
}

function amountIsPositive(value: string | null | undefined) {
  return value != null && (ghsToPesewas(value) ?? 0) > 0;
}

export function PayoutSettlement({ item }: { item: VendorPayoutSettlementDto }) {
  const blocked = item.status === "PAYOUT_BLOCKED";
  const failed = item.status === "PAYOUT_FAILED";
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-bold text-navy">{item.statusLabel}</span>
          {item.expectedDate ? (
            <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
              <Clock3 size={14} aria-hidden /> Expected {formatDate(item.expectedDate)}
            </span>
          ) : item.paidOutAt ? (
            <span className="text-[13px] text-ink-muted">Paid {formatDateTime(item.paidOutAt)}</span>
          ) : null}
        </div>
        <span className="text-[20px] font-extrabold text-navy tabular-nums">
          {displayGhs(item.amountGhs)}
        </span>
      </div>

      {(blocked || failed) && item.blockedReason ? (
        <div className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] text-navy">
          {item.blockedReason}
        </div>
      ) : null}

      {amountIsPositive(item.deductionsGhs) ? (
        <div className="flex flex-col gap-1 text-[13px] leading-[18px] text-ink">
          <span className="font-semibold">Refund deductions: -{displayGhs(item.deductionsGhs)}</span>
          {item.refundDeductions.map((refund) => (
            <span key={`${refund.orderCode}-${refund.at}`}>
              Order {refund.orderCode}: -{displayGhs(refund.takenFromPayoutGhs)}
            </span>
          ))}
          {amountIsPositive(item.extraPaystackFeeGhs) ? (
            <span>
              Paystack fee on the refunded sale (not returned by Paystack): -{displayGhs(item.extraPaystackFeeGhs)}
            </span>
          ) : null}
          {item.deductionNote ? (
            <span className="text-ink-muted">{item.deductionNote}</span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function PayoutsView() {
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
  const query = useVendorPayouts(
    active.id,
    range,
    active.role === "OWNER" && (period !== "custom" || customReady),
  );

  if (active.role !== "OWNER") {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <ErrorState error={new Error("Only the store owner can view payouts.")} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <VendorPageHeader title="Payouts" description="Payout figures reported by Paystack." />
      <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-2">
        {PERIODS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={period === item.value}
            onClick={() => setPeriod(item.value)}
            className={`min-h-11 rounded-full border px-4 text-[14px] font-semibold ${period === item.value ? "border-navy bg-navy text-white" : "border-line bg-white text-navy"}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {period === "custom" ? (
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="From">
            {(control) => (
              <Input
                {...control}
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="To"
            error={from && to && to < from ? "Choose a day on or after the start." : undefined}
          >
            {(control) => (
              <Input
                {...control}
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            )}
          </FormField>
        </div>
      ) : null}

      {period === "custom" && !customReady ? (
        <p className="text-[15px] text-ink-muted">Choose the first and last day.</p>
      ) : query.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : query.data ? (
        <>
          <p className="text-[13px] leading-[18px] text-ink-muted">
            As reported by Paystack. Updated {query.data.updatedAt ? formatDateTime(query.data.updatedAt) : "-"}
          </p>
          {query.data.isStale ? (
            <div className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] text-navy">
              Showing the last known figures (updated {query.data.updatedAt ? formatDateTime(query.data.updatedAt) : "-"})
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Card className="p-4"><span className="block text-[13px] text-ink-muted">Paid out</span><span className="text-[20px] font-bold text-navy tabular-nums">{displayGhs(query.data.totals.paidOutGhs)}</span></Card>
            <Card className="p-4"><span className="block text-[13px] text-ink-muted">Pending payout</span><span className="text-[20px] font-bold text-navy tabular-nums">{displayGhs(query.data.totals.pendingGhs)}</span></Card>
            <Card className="p-4"><span className="block text-[13px] text-ink-muted">Refund deductions</span><span className="text-[20px] font-bold text-navy tabular-nums">{displayGhs(query.data.totals.refundDeductionsGhs)}</span></Card>
            <Card className="p-4"><span className="block text-[13px] text-ink-muted">Extra Paystack fees</span><span className="text-[20px] font-bold text-navy tabular-nums">{displayGhs(query.data.totals.extraPaystackFeesGhs)}</span></Card>
          </div>

          <Card className="flex items-center gap-3 p-4">
            <Landmark size={20} className="text-navy" aria-hidden />
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-navy">{query.data.waitingForPayout.statusLabel}</span>
              <span className="text-[18px] font-bold text-navy tabular-nums">{displayGhs(query.data.waitingForPayout.amountGhs)}</span>
            </div>
          </Card>

          {[...query.data.pending, ...query.data.failed, ...query.data.paidOut].length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-[18px] font-bold text-navy">Settlements</h2>
              <ul className="flex flex-col gap-3">
                {[...query.data.pending, ...query.data.failed, ...query.data.paidOut].map((item) => (
                  <PayoutSettlement key={item.settlementId} item={item} />
                ))}
              </ul>
            </section>
          ) : (
            <Card className="p-5 text-[15px] text-ink-muted">No payout settlements for this period.</Card>
          )}
        </>
      ) : null}
    </div>
  );
}

export function PayoutsDashboardCard({ payouts }: { payouts: import("@/lib/api/types/vendor").VendorPayoutPlatformTotalsDto }) {
  const updated = payouts.updatedAt ? formatDateTime(payouts.updatedAt) : "-";

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy">
            <Landmark size={19} strokeWidth={1.9} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-[18px] leading-6 font-bold text-navy">Payouts</h2>
            <p className="mt-0.5 text-[12px] leading-4 text-ink-muted">
              As reported by Paystack · Updated {updated}
            </p>
          </div>
        </div>
        <Link
          href={"/vendor/payouts" as Route}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[13px] font-bold text-navy transition-colors hover:border-navy-700 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <span className="hidden sm:inline">View payouts</span>
          <span className="sm:hidden">View</span>
          <ArrowUpRight size={15} strokeWidth={2} aria-hidden />
        </Link>
      </div>

      {payouts.isStale ? (
        <div className="flex items-start gap-2 border-b border-warning/20 bg-warning-50 px-4 py-3 text-[13px] leading-[18px] text-navy sm:px-5">
          <TriangleAlert size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <p>
            <span className="font-bold">Showing the last known figures</span>
            <span className="text-ink-muted"> · Updated {updated}</span>
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-3">
        <div className="bg-white px-4 py-4 sm:px-5">
          <span className="block text-[12px] leading-4 font-semibold text-ink-muted">Paid out</span>
          <span className="mt-1 block text-[22px] leading-7 font-extrabold text-navy tabular-nums">
            {displayGhs(payouts.paidOutToVendorsGhs)}
          </span>
        </div>
        <div className="bg-white px-4 py-4 sm:px-5">
          <span className="block text-[12px] leading-4 font-semibold text-ink-muted">Pending payouts</span>
          <span className="mt-1 block text-[22px] leading-7 font-extrabold text-navy tabular-nums">
            {displayGhs(payouts.pendingPayoutsToVendorsGhs)}
          </span>
        </div>
        <div className="bg-white px-4 py-4 sm:px-5">
          <span className="block text-[12px] leading-4 font-semibold text-ink-muted">Refund deductions</span>
          <span className="mt-1 block text-[22px] leading-7 font-extrabold text-navy tabular-nums">
            {displayGhs(payouts.refundDeductionsFromVendorsGhs)}
          </span>
        </div>
      </div>
    </Card>
  );
}
