"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { OrderNumber } from "@/components/shared/OrderNumber";
import { StatusBadge } from "@/components/shared/StatusBadge";
import type { Column } from "@/components/ui/DataTable";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import type { AdminOrderListItem } from "@/lib/api/types/admin";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useAdminList } from "../data";
import { AdminPage, AdminTable, FilterSelect, Filters, SearchFilter, useUrlFilters } from "../ui";

const STATUSES = [
  "AWAITING_PAYMENT",
  "AWAITING_ACCEPTANCE",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERY_ATTEMPTED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ") }));

const MODES = [
  { value: "SELF", label: "Paid by the customer" },
  { value: "PAY_FOR_ME", label: "Pay for Me" },
  { value: "COMMUNITY", label: "Community" },
];

const dayStart = (date: string, addDays = 0) => {
  if (!date) return undefined;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
};

export function OrdersList() {
  const router = useRouter();
  const { values, page, set } = useUrlFilters([
    "search",
    "status",
    "paymentMode",
    "from",
    "to",
    "vendorId",
    "customerId",
  ] as const);
  const query = useAdminList<AdminOrderListItem>("admin/orders", {
    search: values.search,
    status: values.status,
    paymentMode: values.paymentMode,
    vendorId: values.vendorId,
    customerId: values.customerId,
    from: dayStart(values.from),
    to: dayStart(values.to, 1),
    page,
  });

  const columns: Column<AdminOrderListItem>[] = [
    {
      key: "code",
      header: "Order",
      cell: (o) => (
        <span className="flex flex-col">
          <OrderNumber
            orderNumber={o.orderNumber}
            orderNumberDate={o.orderNumberDate}
            reference={o.code}
            size="sm"
          />
          <span className="text-[13px] text-ink-muted">{o.vendor.name}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (o) => (
        <StatusBadge
          kind="order"
          status={o.status}
          timedOut={o.timedOut === true}
          statusLabel={o.statusLabel}
        />
      ),
    },
    {
      key: "payment",
      header: "Payment",
      cell: (o) => <StatusBadge kind="orderPayment" status={o.paymentStatus} />,
    },
    { key: "total", header: "Total", cell: (o) => formatGhs(o.totalGhs), align: "right" },
    {
      key: "created",
      header: "Placed",
      cell: (o) => formatDateTime(o.timestamps.createdAt),
      hideOnMobile: true,
    },
  ];

  return (
    <AdminPage title="Orders">
      <Filters>
        <SearchFilter
          label="Search"
          placeholder="Order code, vendor or phone"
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
          label="Paid by"
          value={values.paymentMode}
          options={MODES}
          onChange={(paymentMode) => set({ paymentMode })}
        />
        <FormField label="From">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={values.from}
              onChange={(e) => set({ from: e.target.value })}
            />
          )}
        </FormField>
        <FormField label="To">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={values.to}
              onChange={(e) => set({ to: e.target.value })}
            />
          )}
        </FormField>
      </Filters>
      {values.vendorId || values.customerId ? (
        <button
          type="button"
          className="w-fit text-[15px] font-semibold text-navy underline"
          onClick={() => set({ vendorId: "", customerId: "" })}
        >
          Showing one {values.vendorId ? "vendor" : "customer"}&apos;s orders · show all
        </button>
      ) : null}
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(o) => o.id}
        onRowClick={(o) => router.push(`/admin/orders/${o.id}` as Route)}
        caption="Orders"
        emptyTitle="No orders match"
        emptyDescription="Try another code, status or date."
        onPage={(p) => set({ page: p })}
      />
    </AdminPage>
  );
}
