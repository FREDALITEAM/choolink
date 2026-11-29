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
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useOrderAction, useVendorOrders, vendorKeys, type OrderBucket } from "../hooks";
import { ACTIVE_GROUPS, VENDOR_STATUS_TEXT } from "./actions";

export const orderHref = (id: string) => `/vendor/orders/${id}` as Route;

export function itemsSummary(order: VendorOrderDto) {
  const names = order.items.map((i) => `${i.quantity} × ${i.mealName}`);
  return names.length > 3
    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
    : names.join(", ");
}

function QuickAccept({ order }: { order: VendorOrderDto }) {
  const { active } = useVendor();
  const { mutateAsync, isPending } = useOrderAction(active.id, order.id);
  return (
    <NetworkButton
      size="lg"
      fullWidth
      loading={isPending}
      loadingLabel="Accepting…"
      onClick={async () => {
        try {
          await mutateAsync({ type: "accept" });
          toast.success(`Order ${order.code} accepted.`);
        } catch (error) {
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
      <Link
        href={orderHref(order.id)}
        className="flex flex-col gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="text-[18px] leading-6 font-bold text-navy tabular-nums">
              {order.code}
            </span>
            <span className="text-[13px] leading-[18px] text-ink-muted">
              {VENDOR_STATUS_TEXT[order.status]}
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

function useBucket(bucket: OrderBucket, page = 1) {
  const { active } = useVendor();
  return useVendorOrders(active.id, bucket, page);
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

function NewList() {
  const query = useBucket("new");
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
        title="No new orders"
        description="New orders appear here within a few seconds. Keep this page open during service."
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

function ActiveList() {
  const query = useBucket("active");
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
        title="Nothing in progress"
        description="Orders you accept stay here until they are collected or delivered."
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

function History() {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const query = useBucket("history", page);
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
      cell: (o) => <span className="font-bold text-navy tabular-nums">{o.code}</span>,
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
      cell: (o) => <StatusBadge kind="order" status={o.status} />,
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
  const newBucket = useBucket("new");
  const newCount = newBucket.data?.data.length;
  const activeCount = useBucket("active").data?.data.filter(
    (o) => o.status !== "AWAITING_ACCEPTANCE",
  ).length;

  const header = (
    <div className="flex flex-col gap-2">
      <VendorPageHeader
        title="Orders"
        description="Review new requests, follow orders in progress, and revisit your order history."
      />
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
                  <NewList />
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
                  <ActiveList />
                </LiveColumn>
              ),
            },
            { value: "history", label: "History", content: <History /> },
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
                  <NewList />
                </LiveColumn>
                <LiveColumn
                  title="In progress"
                  description="Accepted orders to prepare or fulfil"
                  count={activeCount}
                  icon={ChefHat}
                >
                  <ActiveList />
                </LiveColumn>
              </div>
            ),
          },
          { value: "history", label: "History", content: <History /> },
        ]}
      />
    </div>
  );
}
