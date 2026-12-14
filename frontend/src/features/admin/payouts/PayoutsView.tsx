"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import type { AdminPayoutBlockedDto, AdminPayoutsDto } from "@/lib/api/types/admin";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage } from "../ui";
import { Permission, hasPermission } from "@/lib/auth/permissions";

export function PayoutsView() {
  const me = useAdmin();
  const canManage = hasPermission(me.permissions, Permission.PAYMENTS_MANAGE);
  const query = useAdminGet<AdminPayoutsDto>("admin/payouts", undefined, canManage);
  const write = useAdminWrite();
  const [showTestStores, setShowTestStores] = useState(false);
  const [testVendor, setTestVendor] = useState<AdminPayoutBlockedDto | null>(null);

  if (!canManage) {
    return <AdminPage title="Payouts"><EmptyState title="You do not have permission to manage payouts" /></AdminPage>;
  }

  if (query.isPending) return <AdminPage title="Payouts"><Skeleton className="h-80 rounded-xl" /></AdminPage>;
  if (query.isError) return <AdminPage title="Payouts"><ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></AdminPage>;

  const data = query.data;
  const visibleBlocked = data.blocked.filter((item) => showTestStores || !item.isTestVendor);

  return (
    <AdminPage
      title="Payouts"
      description="Paystack payout status and items needing attention"
      actions={
        <Button
          variant="outline"
          disabled={write.isPending}
          onClick={() => void write.mutateAsync({ method: "post", path: "admin/payouts/sync", fallback: "Paystack payouts refreshed." })}
        >
          Refresh from Paystack
        </Button>
      }
    >
      <p className="text-[13px] leading-[18px] text-ink-muted">
        Updated {data.updatedAt ? formatDateTime(data.updatedAt) : "-"}
      </p>
      {data.isStale ? (
        <div className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] text-navy">
          Showing the last known figures (updated {data.updatedAt ? formatDateTime(data.updatedAt) : "-"})
        </div>
      ) : null}
      {data.lastError ? (
        <div role="alert" className="rounded-lg border border-danger/40 bg-danger-50 px-3 py-2 text-[13px] text-danger">
          {data.lastError}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white p-4">
        <div><p className="font-semibold text-navy">Show test stores</p><p className="text-[13px] text-ink-muted">Test-store payout rows are hidden by default.</p></div>
        <Switch checked={showTestStores} onCheckedChange={setShowTestStores} aria-label="Show test stores" />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-bold text-navy">Blocked payouts</h2>
        {visibleBlocked.length === 0 ? <EmptyState title="No blocked payouts" /> : (
          <ul className="flex flex-col gap-3">
            {visibleBlocked.map((item) => (
              <li key={item.settlementId} className="flex flex-col gap-3 rounded-xl border border-danger/30 bg-danger-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <Link href={`/admin/vendors/${item.vendorId}` as Route} className="font-bold text-navy underline">{item.vendorName}</Link>
                    <span className="text-[13px] text-ink-muted">Paystack status: {item.status}</span>
                    {item.blockedReason ? <span className="text-[13px] text-danger">{item.blockedReason}</span> : null}
                  </div>
                  <span className="text-[20px] font-extrabold text-navy tabular-nums">{formatGhs(item.amountGhs)}</span>
                </div>
                <p className="text-[13px] text-ink-muted">
                  Settlement date: {item.settlementDate ? formatDate(item.settlementDate) : "-"}
                  {item.expectedDate ? ` · Expected ${formatDate(item.expectedDate)}` : ""}
                </p>
                {!item.isTestVendor ? (
                  <Button variant="outline" className="w-fit" onClick={() => setTestVendor(item)}>Mark as test store</Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-bold text-navy">Pending payouts</h2>
        {data.pending.length === 0 ? <EmptyState title="No pending payouts" /> : (
          <ul className="flex flex-col gap-3">
            {data.pending.filter((item) => showTestStores || !item.isTestVendor).map((item) => (
              <li key={item.settlementId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4">
                <div><Link href={`/admin/vendors/${item.vendorId}` as Route} className="font-semibold text-navy underline">{item.vendorName}</Link><p className="text-[13px] text-ink-muted">Settlement date: {item.settlementDate ? formatDate(item.settlementDate) : "-"}</p></div>
                <span className="font-bold text-navy tabular-nums">{formatGhs(item.amountGhs)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-bold text-navy">Refunds awaiting Paystack figures</h2>
        {data.refundsAwaitingPaystackFigures.length === 0 ? <EmptyState title="No refunds awaiting figures" /> : (
          <ul className="flex flex-col gap-3">
            {data.refundsAwaitingPaystackFigures.map((refund) => (
              <li key={refund.refundId} className="rounded-xl border border-warning/40 bg-warning-50 p-4">
                <Link href={`/admin/refunds/${refund.refundId}` as Route} className="font-semibold text-navy underline">
                  Refund for order {refund.orderCode}
                </Link>
                <p className="mt-1 text-[13px] text-navy">Paystack has not reported its deduction; vendor not charged yet</p>
                <p className="mt-1 text-[13px] text-ink-muted">{refund.vendorName} · {formatGhs(refund.amountGhs)} · completed {formatDateTime(refund.completedAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ActionDialog
        open={testVendor !== null}
        onOpenChange={(open) => !open && setTestVendor(null)}
        title="Mark this store as a test store?"
        description="Test-store payout problems will be hidden from payout alerts."
        confirmLabel="Mark as test store"
        destructive
        onConfirm={async () => {
          if (!testVendor) return;
          await write.mutateAsync({
            method: "patch",
            path: `admin/vendors/${testVendor.vendorId}/test-vendor`,
            body: { isTestVendor: true },
            fallback: "Store marked as a test store.",
          });
          setTestVendor(null);
          await query.refetch();
        }}
      />
    </AdminPage>
  );
}
