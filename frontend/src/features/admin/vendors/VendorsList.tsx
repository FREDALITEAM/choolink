"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/shared/StatusBadge";
import type { Column } from "@/components/ui/DataTable";
import type { AdminVendorListItem } from "@/lib/api/types/admin";
import { formatDate } from "@/lib/format/dates";
import { useAdminList } from "../data";
import { AdminPage, AdminTable, FilterSelect, Filters, SearchFilter, useUrlFilters } from "../ui";

const STATUSES = [
  { value: "PENDING_REVIEW", label: "Pending review" },
  { value: "CHANGES_REQUESTED", label: "Changes requested" },
  { value: "VERIFIED", label: "Verified" },
  { value: "REJECTED", label: "Rejected" },
  { value: "SUSPENDED", label: "Suspended" },
];
const PAYOUTS = [
  { value: "NOT_SET", label: "Not set" },
  { value: "PENDING", label: "Pending" },
  { value: "ACTIVE", label: "Active" },
  { value: "FAILED", label: "Failed" },
];

export function VendorsList() {
  const router = useRouter();
  const { values, page, set } = useUrlFilters(["status", "payoutStatus", "search"] as const);
  const query = useAdminList<AdminVendorListItem>("admin/vendors", { ...values, page });

  const columns: Column<AdminVendorListItem>[] = [
    {
      key: "name",
      header: "Vendor",
      cell: (v) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">{v.name}</span>
          <span className="text-[13px] text-ink-muted">
            {v.area}, {v.town}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (v) => <StatusBadge kind="vendor" status={v.status} />,
    },
    {
      key: "payout",
      header: "Payout",
      cell: (v) => <StatusBadge kind="payout" status={v.payoutStatus} />,
    },
    { key: "meals", header: "Meals", cell: (v) => v.meals, align: "right", hideOnMobile: true },
    {
      key: "orders",
      header: "Paid orders",
      cell: (v) => v.paidOrders,
      align: "right",
      hideOnMobile: true,
    },
    { key: "applied", header: "Applied", cell: (v) => formatDate(v.createdAt), hideOnMobile: true },
  ];

  return (
    <AdminPage title="Vendors" description="Applications waiting for review come first.">
      <Filters>
        <SearchFilter
          label="Search"
          placeholder="Name, phone or town"
          value={values.search}
          onChange={(search) => set({ search })}
        />
        <FilterSelect
          label="Status"
          value={values.status}
          options={STATUSES}
          onChange={(status) => set({ status })}
        />
        <FilterSelect
          label="Payout"
          value={values.payoutStatus}
          options={PAYOUTS}
          onChange={(payoutStatus) => set({ payoutStatus })}
        />
      </Filters>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(v) => v.id}
        onRowClick={(v) => router.push(`/admin/vendors/${v.id}` as Route)}
        caption="Vendors"
        emptyTitle="No vendors match"
        emptyDescription="Try another status or search."
        onPage={(p) => set({ page: p })}
      />
    </AdminPage>
  );
}
