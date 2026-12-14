"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bike, ChefHat, ChevronRight, Inbox, ShoppingBag } from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { LastSynced } from "@/components/shared/LastSynced";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import type { VendorOrderDto } from "@/lib/api/types/vendor";
import { formatDateTime, formatRelative } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useIsMobile } from "@/lib/hooks/useMediaQuery";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { ApiError } from "@/lib/api/errors";
import { api } from "@/lib/api/client";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useOrderAction, useVendorOrders, vendorKeys, type OrderBucket } from "../hooks";
import { ACTIVE_GROUPS, VENDOR_STATUS_TEXT } from "./actions";
import { OrderNumber } from "@/components/shared/OrderNumber";

export const orderHref = (id: string) => `/vendor/orders/${id}` as Route;

export function itemsSummary(order: VendorOrderDto) {
  const names = order.items.map((i) => `${i.quantity} × ${i.mealName}`);
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")}, +${names.length - 2} more`
    : names.join(", ");
}

function QuickAccept({ order }: { order: VendorOrderDto }) {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = useOrderAction(active.id, order.id);
  return (
    <NetworkButton
      size="lg"
      fullWidth
      disabled={isPending}
      loading={isPending}
      loadingLabel="Accepting…"
      onClick={async () => {
        try {
          const updated = await mutateAsync({ type: "accept" });
          toast.success(
            updated.orderNumber
              ? `Accepted. Order number ${updated.orderNumber}. Write ${updated.orderNumber} on the package.`
              : `Order ${updated.code} accepted.`,
          );
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            try {
              const updated = await queryClient.fetchQuery({
                queryKey: vendorKeys.order(active.id, order.id),
                queryFn: async ({ signal }) =>
                  (await api.get<VendorOrderDto>(`vendor/orders/${order.id}`, { signal })).data,
              });
              if (updated.status === "ACCEPTED") {
                void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(active.id) });
                return;
              }
            } catch {
              // Preserve the original action error when the refetch also fails.
            }
          }
          toast.error(error);
        }
      }}
    >
      Accept
    </NetworkButton>
  );
}

/** One order on the board. New orders count down to `acceptBy` and turn red once the time is up. */
export function BoardCard({ order }: { order: VendorOrderDto }) {
  const queryClient = useQueryClient();
  const { active } = useVendor();
  const now = useNowMinute();
  const [overdue, setOverdue] = useState(false);
  const isNew = order.status === "AWAITING_ACCEPTANCE";
  const paid = order.timestamps.paidAt;

  return (
    <Card
      className={cn(
        "flex flex-col gap-3 p-4 transition-colors",
        isNew && "border-gold/60 bg-gold-100/40",
        overdue && "border-danger bg-danger-50",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <OrderNumber
          orderNumber={order.orderNumber}
          orderNumberDate={order.orderNumberDate}
          reference={order.code}
          size="md"
        />
        <StatusBadge
          kind="order"
          status={order.status}
          timedOut={order.timedOut === true}
          statusLabel={order.statusLabel}
        />
      </div>
      <Link
        href={orderHref(order.id)}
        className="flex flex-col gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="max-w-full truncate text-[13px] font-semibold text-ink">
              {order.recipientName}
            </span>
            {isNew ? (
              <span className="text-[12px] text-ink-muted">Number given when you accept</span>
            ) : null}
            <span className="text-[13px] leading-[18px] text-ink-muted">
              {order.status === "REJECTED" && order.timedOut === true
                ? (order.statusLabel ?? "Time up")
                : VENDOR_STATUS_TEXT[order.status]}
              {paid && now !== null ? ` · paid ${formatRelative(paid, new Date(now))}` : ""}
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-[15px] font-bold text-navy">
            {formatGhs(order.totalGhs)}
            <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
          </span>
        </div>
        <p className="line-clamp-2 text-[15px] leading-[22px] text-ink">{itemsSummary(order)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral" className="normal-case">
            {order.fulfilment === "DELIVERY" ? (
              <Bike size={14} strokeWidth={1.75} aria-hidden />
            ) : (
              <ShoppingBag size={14} strokeWidth={1.75} aria-hidden />
            )}
            {order.fulfilment === "DELIVERY"
              ? `Delivery${order.delivery?.area ? ` · ${order.delivery.area}` : ""}`
              : "Pickup"}
          </Badge>
          {order.cancellationRequest ? (
            <Badge tone="danger" className="normal-case">
              Customer asks to cancel
            </Badge>
          ) : null}
        </div>
      </Link>
      {isNew && order.acceptBy ? (
        <div className="flex flex-col gap-3">
          <CountdownPill
            until={order.acceptBy}
            purpose={`to accept order ${order.code}`}
            className="w-fit"
            onExpire={() => {
              setOverdue(true);
              void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(active.id) });
            }}
          />
          {overdue ? (
            <p className="text-[13px] leading-[18px] font-semibold text-danger">
              Time to accept has passed. ChooLink will refund the customer.
            </p>
          ) : (
            <QuickAccept order={order} />
          )}
        </div>
      ) : null}
    </Card>
  );
}

function BoardSkeleton() {
  return (
    <ul aria-busy="true" className="flex flex-col gap-3">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i}>
          <Skeleton className="h-36 rounded-xl" />
        </li>
      ))}
    </ul>
  );
}

function useBucket(bucket: OrderBucket, page = 1, q = "", date = "") {
  const { active } = useVendor();
  return useVendorOrders(active.id, bucket, page, true, { q, date });
}

function LiveColumn({
  title,
  description,
  count,
  icon: Icon,
  children,
}: {
  title: string;
  description: string;
  count?: number;
  icon: typeof Inbox;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-navy-100 bg-white p-3 shadow-card sm:p-4"
    >
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
          <Icon size={20} strokeWidth={1.8} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-[16px] leading-5 font-bold text-navy">{title}</h2>
          <p className="text-[12px] leading-4 text-ink-muted">{description}</p>
        </div>
        {count !== undefined ? (
          <span className="grid min-w-8 place-items-center rounded-full bg-navy-50 px-2 py-1 text-[13px] leading-4 font-bold text-navy tabular-nums">
            {count}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function NewList({ q, date }: { q: string; date: string }) {
  const query = useBucket("new", 1, q, date);
  if (query.isPending) return <BoardSkeleton />;
  if (query.isError)
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  const orders = query.data.data;
  if (orders.length === 0)
    return (
      <EmptyState
        title={q ? `No orders match '${q}'` : "No new orders"}
        description={
          q
            ? undefined
            : "New orders appear here within a few seconds. Keep this page open during service."
        }
      />
    );
  return (
    <ul className="flex flex-col gap-3">
      {orders.map((order) => (
        <li key={order.id}>
          <BoardCard order={order} />
        </li>
      ))}
    </ul>
  );
}

function ActiveList({ q, date }: { q: string; date: string }) {
  const query = useBucket("active", 1, q, date);
  if (query.isPending) return <BoardSkeleton />;
  if (query.isError)
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  // The API's active bucket also holds new orders; they have their own list.
  const orders = query.data.data.filter((o) => o.status !== "AWAITING_ACCEPTANCE");
  if (orders.length === 0)
    return (
      <EmptyState
        title={q ? `No orders match '${q}'` : "Nothing in progress"}
        description={
          q ? undefined : "Orders you accept stay here until they are collected or delivered."
        }
      />
    );
  return (
    <div className="flex flex-col gap-5">
      {ACTIVE_GROUPS.map((group) => {
        const list = orders.filter((o) => group.status.includes(o.status));
        if (list.length === 0) return null;
        return (
          <section key={group.title} className="flex flex-col gap-3">
            <h3 className="text-[15px] leading-5 font-bold text-navy">
              {group.title} <span className="font-semibold text-ink-muted">({list.length})</span>
            </h3>
            <ul className="flex flex-col gap-3">
              {list.map((order) => (
                <li key={order.id}>
                  <BoardCard order={order} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function History({ q, date }: { q: string; date: string }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const query = useBucket("history", page, q, date);
  if (query.isError)
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );

  const columns: Column<VendorOrderDto>[] = [
    {
      key: "code",
      header: "Order",
      cell: (o) => (
        <OrderNumber
          orderNumber={o.orderNumber}
          orderNumberDate={o.orderNumberDate}
          reference={o.code}
          size="sm"
        />
      ),
    },
    {
      key: "paid",
      header: "Paid",
      cell: (o) => (o.timestamps.paidAt ? formatDateTime(o.timestamps.paidAt) : "—"),
      hideOnMobile: true,
    },
    { key: "items", header: "Items", cell: itemsSummary, hideOnMobile: true },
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
    { key: "total", header: "Total", cell: (o) => formatGhs(o.totalGhs), align: "right" },
    {
      key: "earnings",
      header: "Your earnings",
      cell: (o) => formatGhs(o.vendorEarningsGhs),
      align: "right",
      hideOnMobile: true,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        caption="Finished orders"
        columns={columns}
        rows={query.data?.data ?? []}
        getRowId={(o) => o.id}
        onRowClick={(o) => router.push(orderHref(o.id))}
        loading={query.isPending}
        empty={
          <EmptyState
            title="No finished orders yet"
            description="Completed, rejected and cancelled orders appear here."
          />
        }
      />
      {query.data?.meta?.totalPages && query.data.meta.totalPages > 1 ? (
        <Pagination
          meta={{
            page: query.data.meta.page ?? page,
            totalPages: query.data.meta.totalPages,
            total: query.data.meta.total,
          }}
          onPageChange={setPage}
          disabled={query.isFetching}
        />
      ) : null}
    </div>
  );
}

function CountBadge({ count }: { count: number | undefined }) {
  if (!count) return null;
  return (
    <span className="rounded-full bg-gold px-2 text-[12px] leading-5 font-bold text-navy tabular-nums">
      {count}
    </span>
  );
}

export function OrdersBoard() {
  const isMobile = useIsMobile();
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim().slice(0, 60), 300);
  const [day, setDay] = useState("today");
  const [customDate, setCustomDate] = useState("");
  const today = ghanaDay();
  const date =
    day === "today"
      ? today
      : day === "yesterday"
        ? shiftDay(today, -1)
        : day === "all"
          ? ""
          : customDate;
  const newBucket = useBucket("new", 1, q, date);
  const newCount = newBucket.data?.data.length;
  const activeCount = useBucket("active", 1, q, date).data?.data.filter(
    (o) => o.status !== "AWAITING_ACCEPTANCE",
  ).length;
  const searchAndDate = (
    <div className="grid gap-3 rounded-xl border border-line bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="relative min-w-0">
        <label htmlFor="vendor-order-search" className="sr-only">
          Search orders
        </label>
        <Input
          id="vendor-order-search"
          value={search}
          maxLength={60}
          placeholder="Search number, name, meal or reference"
          className="pr-12"
          onChange={(event) => setSearch(event.target.value)}
        />
        {search ? (
          <button
            type="button"
            aria-label="Clear order search"
            onClick={() => setSearch("")}
            className="absolute top-1/2 right-2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-navy hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            ×
          </button>
        ) : null}
        {/^\d{1,4}$/.test(search.trim()) ? (
          <p className="mt-1 text-[12px] text-ink-muted">Showing order number {search.trim()}</p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="vendor-order-day" className="text-[13px] font-semibold text-ink-muted">
          Day
        </label>
        <select
          id="vendor-order-day"
          value={day === "all" || day === "today" || day === "yesterday" ? day : "date"}
          onChange={(event) => {
            if (event.target.value === "date") {
              setCustomDate(today);
              setDay("custom");
            } else {
              setDay(event.target.value);
            }
          }}
          className="min-h-11 rounded-lg border border-line bg-white px-3 text-[14px] text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="all">All days</option>
          <option value="date">Choose date</option>
        </select>
      </div>
      {day === "custom" ? (
        <Input
          type="date"
          aria-label="Choose order date"
          value={customDate}
          onChange={(event) => setCustomDate(event.target.value)}
        />
      ) : null}
    </div>
  );

  const header = (
    <div className="flex flex-col gap-2">
      <VendorPageHeader
        title="Orders"
        description="Review new requests, follow orders in progress, and revisit your order history."
      />
      {searchAndDate}
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] leading-4 font-medium text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <Activity size={15} strokeWidth={1.8} aria-hidden className="text-success" />
          Live updates every 10 seconds
        </span>
        <LastSynced at={newBucket.dataUpdatedAt} />
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Tabs
          key="mobile"
          label="Order lists"
          items={[
            {
              value: "new",
              label: "New",
              badge: <CountBadge count={newCount} />,
              content: (
                <LiveColumn
                  title="New orders"
                  description="Paid orders waiting for your response"
                  count={newCount}
                  icon={Inbox}
                >
                  <NewList q={q} date={date} />
                </LiveColumn>
              ),
            },
            {
              value: "active",
              label: "Active",
              badge: <CountBadge count={activeCount} />,
              content: (
                <LiveColumn
                  title="In progress"
                  description="Accepted orders to prepare or fulfil"
                  count={activeCount}
                  icon={ChefHat}
                >
                  <ActiveList q={q} date={date} />
                </LiveColumn>
              ),
            },
            {
              value: "history",
              label: "History",
              content: <History key={`${q}-${date}`} q={q} date={date} />,
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      {/* Separate keys: the first render is the phone layout, and its tab value does not exist here. */}
      <Tabs
        key="desktop"
        label="Order lists"
        items={[
          {
            value: "live",
            label: "Live",
            badge: <CountBadge count={(newCount ?? 0) + (activeCount ?? 0)} />,
            content: (
              <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
                <LiveColumn
                  title="New orders"
                  description="Paid orders waiting for your response"
                  count={newCount}
                  icon={Inbox}
                >
                  <NewList q={q} date={date} />
                </LiveColumn>
                <LiveColumn
                  title="In progress"
                  description="Accepted orders to prepare or fulfil"
                  count={activeCount}
                  icon={ChefHat}
                >
                  <ActiveList q={q} date={date} />
                </LiveColumn>
              </div>
            ),
          },
          {
            value: "history",
            label: "History",
            content: <History key={`${q}-${date}`} q={q} date={date} />,
          },
        ]}
      />
    </div>
  );
}

function ghanaDay(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDay(day: string, offset: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, date + offset));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}
