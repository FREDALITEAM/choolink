"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { StatCard } from "@/components/shared/StatCard";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { AdminVendorBalancesDto, PlatformAnalyticsDto } from "@/lib/api/types/admin";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useAdmin } from "../AdminContext";
import { useAdminCount, useAdminGet, useAdminRefundSummary } from "../data";
import { DEFAULT_PERIOD, PeriodPicker, periodQuery, type PeriodState } from "../PeriodPicker";
import { AdminPage } from "../ui";

function Queue({
  label,
  href,
  count,
  isPending,
}: {
  label: string;
  href: string;
  count: number | null;
  isPending: boolean;
}) {
  return (
    <li>
      <Link
        href={href as Route}
        className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <span className="flex-1 text-[15px] font-semibold text-navy">{label}</span>
        {isPending ? (
          <Skeleton className="h-6 w-8" />
        ) : (
          <span
            className={
              count
                ? "rounded-full bg-gold px-2.5 text-[15px] leading-7 font-bold text-navy tabular-nums"
                : "text-[15px] font-semibold text-ink-muted tabular-nums"
            }
          >
            {count ?? "—"}
          </span>
        )}
        <ChevronRight size={18} strokeWidth={1.75} aria-hidden className="text-ink-muted" />
      </Link>
    </li>
  );
}

function WorkQueues() {
  const me = useAdmin();
  const can = (p: (typeof Permission)[keyof typeof Permission]) => hasPermission(me.permissions, p);
  const vendors = useAdminCount(
    "admin/vendors",
    { status: "PENDING_REVIEW" },
    can(Permission.VENDORS_VIEW),
  );
  const payments = useAdminCount(
    "admin/payments",
    { needsReview: true },
    can(Permission.PAYMENTS_VIEW),
  );
  const refunds = useAdminCount(
    "admin/refunds",
    { status: "NEEDS_ATTENTION" },
    can(Permission.PAYMENTS_VIEW),
  );
  const pausedVendors = useAdminGet<AdminVendorBalancesDto>(
    "admin/vendor-balances",
    { onHold: true },
    can(Permission.PAYMENTS_VIEW),
  );
  const reports = useAdminCount("admin/community/reports", {}, can(Permission.COMMUNITY_MODERATE));

  const queues = [
    can(Permission.VENDORS_VIEW) && {
      label: "Vendor applications to review",
      href: "/admin/vendors?status=PENDING_REVIEW",
      ...vendors,
    },
    can(Permission.PAYMENTS_VIEW) && {
      label: "Payments needing review",
      href: "/admin/payments?needsReview=true",
      ...payments,
    },
    can(Permission.PAYMENTS_VIEW) && {
      label: "Refunds needing attention",
      href: "/admin/refunds?status=NEEDS_ATTENTION",
      ...refunds,
    },
    can(Permission.PAYMENTS_VIEW) && {
      label: "Paused stores",
      href: "/admin/vendor-balances?onHold=true",
      count: pausedVendors.data?.items.length ?? null,
      isPending: pausedVendors.isPending,
    },
    can(Permission.COMMUNITY_MODERATE) && {
      label: "Open community reports",
      href: "/admin/community/reports",
      ...reports,
    },
  ].filter(Boolean) as { label: string; href: string; count: number | null; isPending: boolean }[];

  if (queues.length === 0) return null;
  return (
    <section aria-labelledby="queues" className="flex flex-col gap-3">
      <h2 id="queues" className="text-[18px] leading-6 font-bold text-navy">
        Work queues
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {queues.map((q) => (
          <Queue key={q.label} {...q} />
        ))}
      </ul>
    </section>
  );
}

function RefundAttention() {
  const me = useAdmin();
  const enabled = hasPermission(me.permissions, Permission.PAYMENTS_VIEW);
  const query = useAdminRefundSummary(enabled);
  if (!enabled) return null;
  if (query.isError)
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  const summary = query.data;
  const items = [
    { label: "To approve", value: summary?.pendingApproval, href: "/admin/refunds?status=PENDING_APPROVAL" },
    { label: "Failed or needs attention", value: summary?.needsAttention, href: "/admin/refunds?status=NEEDS_ATTENTION" },
    { label: "Late", value: summary?.overdue, href: "/admin/refunds?overdue=true" },
    { label: "Due within a day", value: summary?.dueSoon, href: "/admin/refunds?dueSoon=true" },
    { label: "Open amount", value: summary ? formatGhs(summary.openAmountGhs) : undefined, href: "/admin/refunds?open=true" },
    {
      label: "Oldest open",
      value: summary?.oldestOpenAt ? formatDateTime(summary.oldestOpenAt) : summary ? "None" : undefined,
      href: "/admin/refunds?open=true",
    },
  ];

  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      <h2 className="text-[18px] leading-6 font-bold text-navy">Refunds · needs attention</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="text-[13px] font-semibold text-ink-muted">{item.label}</dt>
            <dd className="mt-1">
              {item.value === undefined ? (
                <Skeleton className="h-7 w-24" />
              ) : (
                <Link
                  href={item.href as Route}
                  className="font-bold text-navy underline decoration-gold underline-offset-2 focus-visible:ring-2 focus-visible:ring-gold"
                >
                  {item.value}
                </Link>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {summary ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">
          {summary.requiresApproval
            ? "New refunds wait for a platform team member to approve them."
            : `${summary.workingDays} working days is the current refund promise.`}
        </p>
      ) : null}
    </Card>
  );
}

function Analytics({ data }: { data: PlatformAnalyticsDto }) {
  const m = data.money;
  const o = data.orders;
  const p = data.people;
  return (
    <>
      <section aria-labelledby="money" className="flex flex-col gap-3">
        <h2 id="money" className="text-[18px] leading-6 font-bold text-navy">
          Money · {formatDate(data.period.from)} to{" "}
          {formatDate(new Date(new Date(data.period.to).getTime() - 1))}
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Gross transaction value" value={formatGhs(m.grossTransactionValueGhs)} />
          <StatCard
            label="Not completed (food)"
            value={formatGhs(m.notStandingGhs)}
            caption={`${m.notStandingOrders} order${m.notStandingOrders === 1 ? "" : "s"}`}
          />
          <StatCard label="Returned to payers (incl. customer fees)" value={formatGhs(m.refundsGhs)} />
          <StatCard label="Vendor share allocated (not a payout)" value={formatGhs(m.vendorShareAllocatedGhs)} />
          <StatCard
            label="Paid out to vendors (Paystack)"
            value={formatGhs(m.settledToVendorsGhs)}
          />
          <StatCard label="Pending payouts" value={formatGhs(m.payouts.pendingPayoutsToVendorsGhs)} />
          <StatCard label="Refund deductions" value={formatGhs(m.payouts.refundDeductionsFromVendorsGhs)} />
        </div>
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Updated {m.payouts.updatedAt ? formatDateTime(m.payouts.updatedAt) : "-"}
        </p>
        {m.payouts.isStale ? (
          <p className="text-[13px] font-semibold text-warning">
            Showing the last known figures (updated {m.payouts.updatedAt ? formatDateTime(m.payouts.updatedAt) : "-"})
          </p>
        ) : null}
        <p className="text-[13px] leading-[18px] text-ink-muted">{m.notes}</p>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Orders paid in the period</h2>
          <dl className="grid grid-cols-2 gap-3 text-[15px]">
            {[
              ["Total", o.total],
              ["Completed", o.completed],
              ["In progress", o.pending],
              ["Rejected or cancelled", o.rejectedOrCancelled],
              ["Paid today", o.paidToday],
              ["Paid this month", o.paidThisMonth],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] font-semibold text-ink-muted">{label}</dt>
                <dd className="text-[22px] font-bold text-navy tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">People</h2>
          <dl className="grid grid-cols-2 gap-3 text-[15px]">
            {[
              ["Customers", p.customers],
              ["New in the period", p.newCustomers],
              ["Vendors", p.vendors],
              ["Selling now", p.sellingVendors],
              ["Vendors with orders", p.vendorsWithOrders],
              ["Applications waiting", p.pendingApplications],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] font-semibold text-ink-muted">{label}</dt>
                <dd className="text-[22px] font-bold text-navy tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
      {data.topVendors.length > 0 ? (
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Top vendors</h2>
          <ol className="flex flex-col divide-y divide-line">
            {data.topVendors.map((v) => (
              <li
                key={v.vendorId}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[15px]"
              >
                <span className="font-semibold text-navy">{v.vendorName}</span>
                <span className="text-ink-muted tabular-nums">
                  {v.paidOrders} orders · {formatGhs(v.grossSalesGhs)} · commission{" "}
                  {formatGhs(v.commissionGhs)}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
    </>
  );
}

export function AdminOverview() {
  const me = useAdmin();
  const canAnalytics = hasPermission(me.permissions, Permission.ANALYTICS_VIEW);
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const query = periodQuery(period);
  const analytics = useAdminGet<PlatformAnalyticsDto>(
    "admin/analytics",
    query ?? undefined,
    canAnalytics && query !== null,
  );

  return (
    <AdminPage title="Overview" description={`Signed in as ${me.firstName} ${me.lastName}.`}>
      <WorkQueues />
      <RefundAttention />
      {canAnalytics ? (
        <>
          <PeriodPicker value={period} onChange={setPeriod} />
          {query === null ? (
            <p className="text-[15px] text-ink-muted">Choose the first and last day.</p>
          ) : analytics.isPending ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          ) : analytics.isError ? (
            <ErrorState
              error={analytics.error}
              onRetry={() => void analytics.refetch()}
              retrying={analytics.isFetching}
            />
          ) : (
            <Analytics data={analytics.data} />
          )}
        </>
      ) : null}
    </AdminPage>
  );
}
