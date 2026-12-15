"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Activity } from "lucide-react";
import { AdminPage, AdminTable, useUrlFilters } from "@/features/admin/ui";
import type { Column } from "@/components/ui/DataTable";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { AdminVendorReliabilityDto } from "@/lib/api/types/review";
import { useAdminList } from "@/features/admin/data";

export function ReliabilityView() {
  const router = useRouter();
  const filters = useUrlFilters(["below"] as const);
  const below = filters.values.below === "true";
  const query = useAdminList<AdminVendorReliabilityDto>("admin/reliability", {
    ...(below ? { below: true } : {}),
    page: filters.page,
  });

  const columns: readonly Column<AdminVendorReliabilityDto>[] = [
    {
      key: "vendor",
      header: "Vendor",
      cell: (item) => (
        <span className="flex flex-col items-start gap-1">
          <span className="font-semibold text-navy">{item.vendor.name}</span>
          <span className="text-[12px] text-ink-muted">{item.vendor.slug}</span>
          {item.vendor.isTestVendor ? <Badge tone="neutral">Test store</Badge> : null}
        </span>
      ),
    },
    {
      key: "reliability",
      header: "Reliability",
      cell: (item) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-bold tabular-nums">
            {item.reliabilityPercent === null ? "—" : `${String(item.reliabilityPercent)}%`}
          </span>
          {item.belowLevel ? <Badge tone="danger">Below level</Badge> : null}
        </span>
      ),
    },
    { key: "paid", header: "Paid orders", cell: (item) => item.paidOrders },
    { key: "timed-out", header: "Timed out", cell: (item) => item.timedOut },
    { key: "rejected", header: "Rejected", cell: (item) => item.rejected },
    { key: "cancelled", header: "Vendor cancelled", cell: (item) => item.cancelledByVendor },
    {
      key: "accept",
      header: "Avg. accept",
      cell: (item) =>
        item.avgAcceptMinutes === null ? "—" : `${String(item.avgAcceptMinutes)} min`,
    },
  ];

  return (
    <AdminPage
      title="Vendor reliability"
      description="A view of paid orders that timed out, were rejected, or were cancelled by the vendor."
      actions={
        <Button
          variant={below ? "primary" : "outline"}
          aria-pressed={below}
          onClick={() => filters.set({ below: below ? "" : "true" })}
        >
          <Activity size={17} aria-hidden />
          {below ? "Showing below level" : "Below level only"}
        </Button>
      }
    >
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(item) => item.vendor.id}
        onRowClick={(item) => router.push(`/admin/vendors/${item.vendor.id}` as Route)}
        caption="Vendor reliability"
        emptyTitle={below ? "No vendors below the alert level" : "No reliability data yet"}
        emptyDescription={
          below
            ? "Vendors appear here when their paid-order reliability falls below the configured level."
            : "Reliability appears after vendors have paid orders in the measurement period."
        }
        onPage={(page) => filters.set({ page })}
      />
    </AdminPage>
  );
}
