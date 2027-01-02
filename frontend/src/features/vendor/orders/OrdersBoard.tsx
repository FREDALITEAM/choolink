"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bike, ChefHat, ChevronRight, Inbox, Search, ShoppingBag, TimerOff } from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { LastSynced } from "@/components/shared/LastSynced";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import type { VendorOrderDto } from "@/lib/api/types/vendor";
import type { OrderStatus } from "@/lib/api/types/order";
import { formatDateTime, formatRelative } from "@/lib/format/dates";
import { formatGhs, mulGhs } from "@/lib/format/money";
import { currentServerTimeMs } from "@/lib/time/server-clock";
import { useIsMobile } from "@/lib/hooks/useMediaQuery";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { ApiError } from "@/lib/api/errors";
import { api } from "@/lib/api/client";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useAcknowledgeVendorOrderNotifications } from "@/features/notifications/hooks";
import { useOrderAction, useVendorOrders, vendorKeys, type OrderBucket } from "../hooks";
import {
  ACTION_DONE,
  ACTION_LABEL,
  ACTION_PENDING,
  ACTIVE_GROUPS,
  isAcceptanceOverdue,
  vendorActions,
  VENDOR_STATUS_TEXT,
} from "./actions";
import { CompleteDialog, DeliveredDialog, DeliveryLinkCard, DispatchSheet } from "./OrderDialogs";
import { OrderNumber } from "@/components/shared/OrderNumber";

export const orderHref = (id: string) => `/vendor/orders/${id}` as Route;

export function itemsSummary(order: VendorOrderDto) {
  const names = order.items.map((item) => `${item.quantity} × ${item.mealName}`);
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")}, +${names.length - 2} more`
    : names.join(", ");
}

function boardItemsSummary(order: VendorOrderDto) {
  const names = order.items.map((item) => {
    const meal = `${item.quantity} × ${item.mealName}`;
    if (item.extras.length === 0) return meal;

    const extras = item.extras.map((extra) => {
      const quantity = extra.quantity > 1 ? `${extra.quantity} × ` : "";
      const amount = formatGhs(mulGhs(extra.unitPriceGhs, extra.quantity));
      return `${quantity}${extra.displayName} (${amount})`;
    });

    return `${meal} + ${extras.join(", ")}${item.quantity > 1 ? " per meal" : ""}`;
  });
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")}, +${names.length - 2} more`
    : names.join(", ");
}

function CustomerNotePreview({ message }: { message: string }) {
  const [typedMessage, setTypedMessage] = useState("");

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const finishTimer = window.setTimeout(() => setTypedMessage(message), 0);
      return () => window.clearTimeout(finishTimer);
    }

    let visibleCharacters = 0;
    const timer = window.setInterval(() => {
      visibleCharacters = Math.min(visibleCharacters + 1, message.length);
      setTypedMessage(message.slice(0, visibleCharacters));
      if (visibleCharacters >= message.length) window.clearInterval(timer);
    }, 20);

    return () => window.clearInterval(timer);
  }, [message]);

  return (
    <p
      role="note"
      aria-label={`Customer message: ${message}`}
      className="min-w-0 truncate border-l-2 border-gold pl-2 text-[12px] leading-4 text-ink-muted"
    >
      <span aria-hidden="true">
        <span className="font-bold text-navy">msg:</span> {typedMessage}
      </span>
    </p>
  );
}

function historyEventDate(order: VendorOrderDto, nowMs: number): string {
  if (order.status === "CANCELLED")
    return order.timestamps.cancelledAt ?? order.timestamps.paidAt ?? order.timestamps.createdAt;
  if (order.status === "REJECTED")
    return order.timestamps.rejectedAt ?? order.timestamps.paidAt ?? order.timestamps.createdAt;
  if (order.status === "COMPLETED")
    return order.timestamps.completedAt ?? order.timestamps.paidAt ?? order.timestamps.createdAt;
  if (isAcceptanceOverdue(order, nowMs))
    return order.acceptBy ?? order.timestamps.paidAt ?? order.timestamps.createdAt;
  return order.timestamps.paidAt ?? order.timestamps.createdAt;
}

function QuickAccept({
  order,
  onAcceptanceExpire,
}: {
  order: VendorOrderDto;
  onAcceptanceExpire: () => void;
}) {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = useOrderAction(active.id, order.id);
  const { acknowledge } = useAcknowledgeVendorOrderNotifications(active.id, order.id);
  return (
    <NetworkButton
      size="lg"
      fullWidth
      disabled={isPending}
      loading={isPending}
      loadingLabel="Accepting…"
      onClick={async () => {
        if (order.acceptBy && Date.parse(order.acceptBy) <= currentServerTimeMs()) {
          toast.info("The acceptance time has passed. ChooLink will refund the customer.");
          void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(active.id) });
          return;
        }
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
                const snapshotAt = new Date(currentServerTimeMs()).toISOString();
                void acknowledge(snapshotAt).catch(() => undefined);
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
      {order.acceptBy ? (
        <CountdownPill
          until={order.acceptBy}
          purpose={`to accept order ${order.code}`}
          onExpire={onAcceptanceExpire}
        />
      ) : null}
    </NetworkButton>
  );
}

/** Keep the next available action on the active-order card for quick service-floor updates. */
function BoardQuickAction({ order }: { order: VendorOrderDto }) {
  const { active } = useVendor();
  const { mutateAsync, isPending } = useOrderAction(active.id, order.id);
  const [dialog, setDialog] = useState<"complete" | "dispatch" | "delivered" | null>(null);
  const [deliveryLink, setDeliveryLink] = useState<string | null>(null);
  const action = vendorActions(order)[0];

  if (!action) return null;

  async function run() {
    if (action === "complete" || action === "dispatch" || action === "delivered") {
      setDialog(action);
      return;
    }

    if (action !== "preparing" && action !== "ready" && action !== "redispatch") return;

    try {
      await mutateAsync({ type: action });
      const message = ACTION_DONE[action];
      if (message) toast.success(message);
    } catch (error) {
      toast.error(error);
    }
  }

  return (
    <>
      <NetworkButton
        size="md"
        className="ml-auto max-w-full px-3 text-[13px]"
        onClick={() => void run()}
        loading={isPending}
        loadingLabel={ACTION_PENDING[action] ?? "Updating…"}
        disabled={isPending}
        aria-label={`${ACTION_LABEL[action]} for order ${order.orderNumber ?? order.code}`}
      >
        {ACTION_LABEL[action]}
      </NetworkButton>
      {deliveryLink ? (
        <div className="w-full">
          <DeliveryLinkCard order={order} url={deliveryLink} />
        </div>
      ) : null}
      {dialog === "dispatch" ? (
        <DispatchSheet
          order={order}
          vendorId={active.id}
          open
          onOpenChange={(open) => setDialog(open ? "dispatch" : null)}
          onLink={setDeliveryLink}
        />
      ) : null}
      {dialog === "complete" ? (
        <CompleteDialog
          order={order}
          vendorId={active.id}
          open
          onOpenChange={(open) => setDialog(open ? "complete" : null)}
        />
      ) : null}
      {dialog === "delivered" ? (
        <DeliveredDialog
          order={order}
          vendorId={active.id}
          open
          onOpenChange={(open) => setDialog(open ? "delivered" : null)}
        />
      ) : null}
    </>
  );
}

/** One order on the board. New orders count down to `acceptBy` and turn red once the time is up. */
export function BoardCard({ order }: { order: VendorOrderDto }) {
  const queryClient = useQueryClient();
  const { active } = useVendor();
  const now = useNowMinute();
  const [overdue, setOverdue] = useState(false);
  const isNew = order.status === "AWAITING_ACCEPTANCE";
  const acceptanceExpired = isNew && (overdue || isAcceptanceOverdue(order, currentServerTimeMs()));
  const paid = order.timestamps.paidAt;

  return (
    <Card
      className={cn(
        "flex flex-col gap-3 p-4 transition-colors",
        isNew && "border-gold/60 bg-gold-100/40",
        acceptanceExpired && "border-danger/40 bg-danger-50",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <OrderNumber
          orderNumber={order.orderNumber}
          orderNumberDate={order.orderNumberDate}
          reference={order.code}
          size="md"
        />
        {acceptanceExpired ? (
          <Badge tone="danger" className="normal-case">
            <TimerOff size={13} strokeWidth={1.8} aria-hidden /> Time up
          </Badge>
        ) : (
          <StatusBadge
            kind="order"
            status={order.status}
            timedOut={order.timedOut === true}
            statusLabel={order.statusLabel}
          />
        )}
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
            {isNew && !acceptanceExpired ? (
              <span className="text-[12px] text-ink-muted">Number given when you accept</span>
            ) : null}
            <span className="text-[13px] leading-[18px] text-ink-muted">
              {acceptanceExpired
                ? "Acceptance time passed"
                : order.status === "REJECTED" && order.timedOut === true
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
        <p className="line-clamp-2 text-[15px] leading-[22px] text-ink">{boardItemsSummary(order)}</p>
      </Link>
      {order.customerNote?.trim() ? (
        <CustomerNotePreview key={`${order.id}:${order.customerNote}`} message={order.customerNote.trim()} />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          tone="neutral"
          className={cn("normal-case", order.fulfilment === "DELIVERY" && "bg-brand-navy text-white")}
        >
          {order.fulfilment === "DELIVERY" ? (
            <>
              <span className="delivery-bike-motion relative inline-flex size-[14px] shrink-0" aria-hidden>
                <Bike
                  size={14}
                  strokeWidth={1.75}
                  className="absolute inset-0 text-white"
                  aria-hidden
                />
                <Bike
                  size={14}
                  strokeWidth={1.75}
                  className="delivery-bike-red absolute inset-0 text-red-300"
                  aria-hidden
                />
              </span>
              <span className="relative inline-grid">
                <span className="col-start-1 row-start-1">Delivery</span>
                <span
                  aria-hidden="true"
                  className="delivery-word-green col-start-1 row-start-1 text-green-300"
                >
                  Delivery
                </span>
              </span>
              {order.delivery?.area ? (
                <span className="relative inline-grid">
                  <span className="col-start-1 row-start-1">· {order.delivery.area}</span>
                  <span
                    aria-hidden="true"
                    className="delivery-area-yellow col-start-1 row-start-1 text-yellow-200"
                  >
                    · {order.delivery.area}
                  </span>
                </span>
              ) : null}
            </>
          ) : (
            <>
              <ShoppingBag size={14} strokeWidth={1.75} aria-hidden />
              Pickup
            </>
          )}
        </Badge>
        {order.cancellationRequest ? (
          <Badge tone="danger" className="normal-case">
            Customer asks to cancel
          </Badge>
        ) : null}
        {!isNew && !acceptanceExpired ? <BoardQuickAction order={order} /> : null}
      </div>
      {acceptanceExpired ? (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border border-danger/30 bg-danger-50 p-3 text-[14px] leading-5 text-ink"
        >
          <p className="flex items-center gap-2 font-bold text-danger">
            <TimerOff size={18} strokeWidth={1.8} aria-hidden /> Acceptance time passed
          </p>
          <p>You can no longer accept this order. ChooLink will refund the customer.</p>
        </div>
      ) : isNew && order.acceptBy ? (
        <QuickAccept
          order={order}
          onAcceptanceExpire={() => {
            setOverdue(true);
            void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(active.id) });
          }}
        />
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

function useBucket(
  bucket: OrderBucket,
  page = 1,
  q = "",
  date = "",
  status?: OrderStatus,
  enabled = true,
) {
  const { active } = useVendor();
  return useVendorOrders(active.id, bucket, page, enabled, { q, date, status });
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
  const orders = query.data.data.filter(
    (order) => !isAcceptanceOverdue(order, currentServerTimeMs()),
  );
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

function History({
  q,
  date,
}: {
  q: string;
  date: string;
}) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"all" | "completed" | "unsuccessful">("all");
  const query = useBucket("history", page, q, date, undefined, filter === "all");
  const completedQuery = useBucket(
    "history",
    page,
    q,
    date,
    "COMPLETED",
    filter === "completed",
  );
  const rejectedQuery = useBucket(
    "history",
    page,
    q,
    date,
    "REJECTED",
    filter === "unsuccessful",
  );
  const cancelledQuery = useBucket(
    "history",
    page,
    q,
    date,
    "CANCELLED",
    filter === "unsuccessful",
  );
  const overdueQuery = useBucket(
    "new",
    1,
    q,
    date,
    undefined,
    filter !== "completed",
  );
  const now = currentServerTimeMs();
  const filteredError =
    filter === "completed"
      ? completedQuery.error
      : filter === "unsuccessful"
        ? rejectedQuery.error ?? cancelledQuery.error ?? overdueQuery.error
        : query.error ?? overdueQuery.error;
  const filteredPending =
    filter === "completed"
      ? completedQuery.isPending
      : filter === "unsuccessful"
        ? rejectedQuery.isPending || cancelledQuery.isPending || overdueQuery.isPending
        : query.isPending || overdueQuery.isPending;
  const filteredFetching =
    filter === "completed"
      ? completedQuery.isFetching
      : filter === "unsuccessful"
        ? rejectedQuery.isFetching || cancelledQuery.isFetching || overdueQuery.isFetching
        : query.isFetching || overdueQuery.isFetching;
  if (filteredError)
    return (
      <ErrorState
        error={filteredError}
        onRetry={() => {
          if (filter === "completed") void completedQuery.refetch();
          else if (filter === "unsuccessful") {
            void rejectedQuery.refetch();
            void cancelledQuery.refetch();
            void overdueQuery.refetch();
          } else {
            void query.refetch();
            void overdueQuery.refetch();
          }
        }}
        retrying={filteredFetching}
      />
    );

  const overdueOrders =
    page === 1
      ? (overdueQuery.data?.data.filter((order) => isAcceptanceOverdue(order, now)) ?? [])
      : [];
  const orders =
    filter === "completed"
      ? (completedQuery.data?.data ?? [])
      : filter === "unsuccessful"
        ? [...(rejectedQuery.data?.data ?? []), ...(cancelledQuery.data?.data ?? []), ...overdueOrders]
        : [...(query.data?.data ?? []), ...overdueOrders];
  const visibleOrders = [...new Map(orders.map((order) => [order.id, order])).values()].sort(
    (a, b) => Date.parse(b.timestamps.createdAt) - Date.parse(a.timestamps.createdAt),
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
      key: "date",
      header: "Date",
      cell: (o) => formatDateTime(historyEventDate(o, now)),
    },
    { key: "items", header: "Items", cell: itemsSummary, hideOnMobile: true },
    {
      key: "status",
      header: "Status",
      cell: (o) => (
        <StatusBadge
          kind="order"
          status={o.status}
          timedOut={o.timedOut === true || isAcceptanceOverdue(o, now)}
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
      <div role="group" aria-label="Filter order history" className="flex flex-wrap gap-2">
        {([
          ["all", "All"],
          ["completed", "Completed"],
          ["unsuccessful", "Unsuccessful"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              setPage(1);
            }}
            className={cn(
              "min-h-10 touch-manipulation rounded-lg px-3 text-[13px] leading-5 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              filter === value
                ? "bg-navy text-white"
                : "border border-line bg-surface text-ink hover:bg-navy-50",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <DataTable
        caption={filter === "unsuccessful" ? "Unsuccessful orders" : "Order history"}
        columns={columns}
        rows={visibleOrders}
        getRowId={(o) => o.id}
        onRowClick={(o) => router.push(orderHref(o.id))}
        loading={filteredPending}
        empty={
          <EmptyState
            title={filter === "unsuccessful" ? "No unsuccessful orders" : "No orders here yet"}
            description={
              filter === "unsuccessful"
                ? "Timed-out, rejected and cancelled orders appear here."
                : "Completed, timed-out and cancelled orders appear here."
            }
          />
        }
      />
      {(() => {
        const totalPages =
          filter === "completed"
            ? completedQuery.data?.meta?.totalPages
            : filter === "unsuccessful"
              ? Math.max(
                  rejectedQuery.data?.meta?.totalPages ?? 1,
                  cancelledQuery.data?.meta?.totalPages ?? 1,
                )
              : query.data?.meta?.totalPages;
        const total =
          filter === "completed"
            ? completedQuery.data?.meta?.total
            : filter === "unsuccessful"
              ? (rejectedQuery.data?.meta?.total ?? 0) + (cancelledQuery.data?.meta?.total ?? 0)
              : query.data?.meta?.total;
        return totalPages && totalPages > 1 ? (
        <Pagination
          meta={{
            page,
            totalPages,
            total,
          }}
          onPageChange={setPage}
          disabled={filteredFetching}
        />
        ) : null;
      })()}
    </div>
  );
}

function CountBadge({ count }: { count: number | undefined }) {
  if (!count) return null;
  return (
    <span className="rounded-full bg-gold px-2 text-[12px] leading-5 font-bold text-brand-navy-deep tabular-nums">
      {count}
    </span>
  );
}

export function OrdersBoard() {
  const isMobile = useIsMobile();
  const orderSearchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim().slice(0, 60), 300);
  const [day, setDay] = useState("today");
  const [customDate, setCustomDate] = useState("");

  useEffect(() => {
    if (window.location.hash !== "#vendor-order-search") return;
    const frame = window.requestAnimationFrame(() => {
      setSearch("");
      setDay("all");
      orderSearchRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const now = currentServerTimeMs();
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
  const newOrders = newBucket.data?.data ?? [];
  const newCount = newBucket.data
    ? newOrders.filter((order) => !isAcceptanceOverdue(order, now)).length
    : undefined;
  const activeCount = useBucket("active", 1, q, date).data?.data.filter(
    (o) => o.status !== "AWAITING_ACCEPTANCE",
  ).length;
  const searchAndDate = (
    <div className="sticky top-[calc(6.75rem+env(safe-area-inset-top))] z-20 -mx-4 grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-2 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur-sm md:top-16 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
      <div className="relative min-w-0">
        <label htmlFor="vendor-order-search" className="sr-only">
          Search orders by number, reference, customer, or meal
        </label>
        <Search
          size={18}
          strokeWidth={1.8}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-navy"
        />
        <Input
          ref={orderSearchRef}
          id="vendor-order-search"
          value={search}
          maxLength={60}
          placeholder="Search orders"
          className={cn(
            "border-navy/25 bg-surface-elevated shadow-card placeholder:text-ink-muted/70 pl-10 touch-manipulation",
            search ? "pr-12" : "pr-3",
          )}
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
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="vendor-order-day" className="sr-only">
          Filter orders by day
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
          className="min-h-11 w-full touch-manipulation rounded-lg border border-line bg-surface px-2 text-[14px] text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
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
          className="col-span-2 w-full sm:col-span-1 sm:col-start-2 sm:w-48"
        />
      ) : null}
    </div>
  );

  const header = <h1 className="text-[22px] leading-7 font-bold tracking-tight text-navy">Orders</h1>;
  const liveStatus = (
    <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] leading-4 font-medium text-ink-muted">
      <span className="inline-flex items-center gap-1.5">
        <Activity size={15} strokeWidth={1.8} aria-hidden className="text-success" />
        Live updates every 10 seconds
      </span>
      <LastSynced at={newBucket.dataUpdatedAt} />
    </div>
  );

  if (isMobile) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        {searchAndDate}
        {liveStatus}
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
              content: (
                <History key={`${q}-${date}`} q={q} date={date} />
              ),
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      {searchAndDate}
      {liveStatus}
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
            content: (
              <History key={`${q}-${date}`} q={q} date={date} />
            ),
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
