"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bike,
  ChevronDown,
  ExternalLink,
  MessageSquareText,
  Phone,
  Search,
  Store,
  TimerOff,
} from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { LastSynced } from "@/components/shared/LastSynced";
import { FoodImage } from "@/components/shared/FoodImage";
import { OrderTimeline } from "@/components/shared/OrderTimeline";
import { OrderNumber } from "@/components/shared/OrderNumber";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type { VendorOrderDto } from "@/lib/api/types/vendor";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs, mulGhs } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { currentServerTimeMs, serverTimeFromWallClock } from "@/lib/time/server-clock";
import { useAcknowledgeVendorOrderNotifications } from "@/features/notifications/hooks";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useOrderAction, useVendorOrder } from "../hooks";
import {
  ACTION_DONE,
  ACTION_LABEL,
  ACTION_PENDING,
  ATTEMPT_REASONS,
  CANCEL_REASONS,
  REJECT_REASONS,
  vendorActions,
  type ActionKind,
} from "./actions";
import {
  CancellationDecisionDialog,
  CompleteDialog,
  DeliveredDialog,
  DispatchSheet,
  ReasonDialog,
  DeliveryLinkCard,
} from "./OrderDialogs";

type DialogKind =
  "reject" | "cancel" | "attempt-failed" | "dispatch" | "complete" | "delivered" | "decide";

/** The delivery link is only given once, so it is kept for this tab in case the page reloads. */
const deliveryLinkKey = (orderId: string) => `cl_delivery_link_${orderId}`;
function readDeliveryLink(orderId: string): string | null {
  try {
    return sessionStorage.getItem(deliveryLinkKey(orderId));
  } catch {
    return null;
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</dt>
      <dd className="text-[15px] leading-[22px] text-ink">{children}</dd>
    </div>
  );
}

function Details({ order }: { order: VendorOrderDto }) {
  const d = order.delivery;
  return (
    <Card className="flex flex-col gap-5 rounded-2xl p-5 shadow-card sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">Customer & fulfilment</h2>
        </div>
        <Badge tone="neutral" className="normal-case">
          {order.fulfilment === "PICKUP" ? (
            <>
              <Store size={14} strokeWidth={1.75} aria-hidden /> Pickup
            </>
          ) : (
            <>
              <Bike size={14} strokeWidth={1.75} aria-hidden /> Delivery
            </>
          )}
        </Badge>
      </div>
      {order.customerNote ? (
        <div
          role="note"
          aria-label="Customer note"
          className="rounded-xl border border-gold/40 bg-gold-50 p-3 sm:p-4"
        >
          <p className="mb-1.5 flex items-center gap-2 text-[13px] leading-[18px] font-bold text-gold-700">
            <MessageSquareText size={16} strokeWidth={1.8} aria-hidden />
            Customer note:
          </p>
          <p className="break-words text-[15px] leading-[22px] text-ink">{order.customerNote}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-50/70 p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-[15px] font-semibold text-navy">{order.recipientName}</p>
          <p className="text-[15px] text-ink-muted tabular-nums">
            {formatPhone(order.recipientPhone)}
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={`tel:${order.recipientPhone}`}>
            <Phone size={18} strokeWidth={1.75} aria-hidden />
            Call customer
          </a>
        </Button>
      </div>
      {d ? (
        <dl className="grid gap-3 sm:grid-cols-2">
          {d.zone ? <Row label="Zone">{d.zone}</Row> : null}
          <Row label="Area">{[d.area, d.town].filter(Boolean).join(", ") || "—"}</Row>
          {d.landmark ? <Row label="Landmark">{d.landmark}</Row> : null}
          {d.directions ? <Row label="Directions">{d.directions}</Row> : null}
          {d.deliveryGuyName || d.deliveryGuyPhone ? (
            <Row label="Delivery guy">
              {d.deliveryGuyName}
              {d.deliveryGuyPhone ? (
                <>
                  {d.deliveryGuyName ? " · " : null}
                  <a
                    className="font-semibold text-navy underline"
                    href={`tel:${d.deliveryGuyPhone}`}
                  >
                    {formatPhone(d.deliveryGuyPhone)}
                  </a>
                </>
              ) : null}
            </Row>
          ) : null}
          {d.attempts > 0 ? (
            <Row label="Failed attempts">
              {d.attempts}
              {d.lastAttemptNote ? ` · last: ${d.lastAttemptNote}` : ""}
            </Row>
          ) : null}
          {d.mapUrl ? (
            <div className="sm:col-span-2">
              <Button asChild variant="link">
                <a href={d.mapUrl} target="_blank" rel="noopener noreferrer">
                  Open the customer&apos;s map pin
                  <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
                </a>
              </Button>
            </div>
          ) : null}
        </dl>
      ) : null}
    </Card>
  );
}

function Items({ order }: { order: VendorOrderDto }) {
  return (
    <Card className="flex flex-col gap-4 rounded-2xl p-4 shadow-card sm:p-6">
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Order items</h2>
        <span className="shrink-0 rounded-lg bg-navy-50 px-2.5 py-1 text-[12px] leading-4 font-semibold text-navy tabular-nums">
          {order.items.length} {order.items.length === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          {order.timestamps.paidAt ? (
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-[14px] leading-5">
              <span className="font-semibold text-ink-muted">Paid</span>
              <time
                dateTime={order.timestamps.paidAt}
                className="font-semibold text-ink tabular-nums"
              >
                {formatDateTime(order.timestamps.paidAt)}
              </time>
            </p>
          ) : null}
          <p className="mt-0.5 text-[12px] leading-4 text-ink-muted tabular-nums">
            Placed{" "}
            <time dateTime={order.timestamps.createdAt}>
              {formatDateTime(order.timestamps.createdAt)}
            </time>
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <span className="sr-only">Payment status:</span>
          <StatusBadge kind="orderPayment" status={order.paymentStatus} />
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {order.items.map((line, i) => (
          <li key={`${line.mealId}-${i}`} className="flex gap-3 py-4 first:pt-0 last:pb-0 sm:gap-4">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-navy-50 sm:size-[72px]">
              <FoodImage src={line.imageUrl} sizes="72px" />
            </div>
            <div className="flex min-w-0 flex-1 justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] leading-5 font-bold text-navy sm:text-[16px]">
                  {line.quantity} × {line.mealName}
                </p>
                {line.forName ? (
                  <p className="mt-0.5 text-[13px] leading-5 font-semibold text-gold-700">
                    For {line.forName}
                  </p>
                ) : null}
                {line.extras.length > 0 ? (
                  <p className="mt-1 text-[13px] leading-5 text-ink-muted">
                    <span className="font-semibold text-ink-muted">
                      {line.quantity > 1 ? "Add-ons per meal: " : "Add-ons: "}
                    </span>
                    {line.extras.map((extra, extraIndex) => (
                      <span key={`${extra.extraId}-${extra.optionId}`} className="break-words">
                        {extra.quantity > 1 ? `${extra.quantity} × ` : ""}
                        {extra.displayName}{" "}
                        <span className="whitespace-nowrap font-semibold text-ink tabular-nums">
                          ({formatGhs(mulGhs(extra.unitPriceGhs, extra.quantity))})
                        </span>
                        {extraIndex < line.extras.length - 1 ? ", " : ""}
                      </span>
                    ))}
                  </p>
                ) : null}
                {line.quantity > 1 ? (
                  <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
                    {formatGhs(line.unitPriceGhs)} each
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 text-[15px] font-semibold text-ink tabular-nums">
                {formatGhs(line.lineTotalGhs)}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-2 border-t border-line pt-4 text-[14px] leading-5 sm:text-[15px]">
        <div className="flex justify-between">
          <dt>Food</dt>
          <dd className="tabular-nums">{formatGhs(order.itemsSubtotalGhs)}</dd>
        </div>
        {order.fulfilment === "DELIVERY" ? (
          <div className="flex justify-between">
            <dt>Delivery fee</dt>
            <dd className="tabular-nums">{formatGhs(order.deliveryFeeGhs)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-line pt-3 text-[16px] font-bold text-navy">
          <dt>Customer paid</dt>
          <dd className="tabular-nums">{formatGhs(order.totalGhs)}</dd>
        </div>
        <div className="flex justify-between text-[13px] text-ink-muted">
          <dt>ChooLink commission</dt>
          <dd className="tabular-nums">−{formatGhs(order.commissionGhs)}</dd>
        </div>
        <div className="flex justify-between rounded-xl bg-success/5 px-3 py-2 font-bold text-success">
          <dt>Your earnings</dt>
          <dd className="tabular-nums">{formatGhs(order.vendorEarningsGhs)}</dd>
        </div>
      </dl>
    </Card>
  );
}

export function VendorOrderView({ id }: { id: string }) {
  const { active } = useVendor();
  const query = useVendorOrder(active.id, id);
  const action = useOrderAction(active.id, id);
  const { acknowledge } = useAcknowledgeVendorOrderNotifications(active.id, id);
  const acknowledgedOrder = useRef<string | null>(null);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [running, setRunning] = useState<ActionKind | null>(null);
  const [deliveryLink, setDeliveryLink] = useState<string | null>(null);
  const [expiredOrderId, setExpiredOrderId] = useState<string | null>(null);

  useEffect(() => {
    const saved = readDeliveryLink(id);
    if (saved) {
      const timer = setTimeout(() => setDeliveryLink(saved), 0);
      return () => clearTimeout(timer);
    }
  }, [id]);

  useEffect(() => {
    if (
      !query.data ||
      query.data.id !== id ||
      query.dataUpdatedAt <= 0 ||
      query.isFetching ||
      !query.isFetchedAfterMount
    )
      return;
    const key = `${active.id}:${id}`;
    if (acknowledgedOrder.current === key) return;
    acknowledgedOrder.current = key;

    // React Query records dataUpdatedAt using the device clock; align it to the API clock so later alerts stay unread.
    const snapshotAt = new Date(serverTimeFromWallClock(query.dataUpdatedAt)).toISOString();
    void acknowledge(snapshotAt).catch((error: unknown) => {
      console.error("Could not mark this order's notifications as read.", error);
    });
  }, [
    acknowledge,
    active.id,
    id,
    query.data,
    query.dataUpdatedAt,
    query.isFetchedAfterMount,
    query.isFetching,
  ]);

  if (query.isPending) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <EmptyState
          headingLevel={1}
          title="We can't find this order"
          description="It may belong to another workspace."
          action={
            <Button asChild>
              <Link href={"/vendor/orders" as Route}>Back to orders</Link>
            </Button>
          }
        />
      );
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }

  const order = query.data;
  const acceptanceExpired =
    order.status === "AWAITING_ACCEPTANCE" &&
    (order.timedOut === true || expiredOrderId === order.id);
  const acceptanceTimedOut =
    acceptanceExpired || (order.status === "REJECTED" && order.timedOut === true);
  const actions = acceptanceExpired ? [] : vendorActions(order);
  const [primary, ...secondary] = actions;
  const suspended = active.status === "SUSPENDED";

  function markAcceptanceExpired() {
    setExpiredOrderId(order.id);
    void query.refetch();
  }

  function storeLink(url: string) {
    setDeliveryLink(url);
    try {
      sessionStorage.setItem(deliveryLinkKey(id), url);
    } catch {
      // The link is still shown until the page is left.
    }
  }

  async function run(kind: ActionKind) {
    if (
      kind === "accept" &&
      order.acceptBy &&
      Date.parse(order.acceptBy) <= currentServerTimeMs()
    ) {
      markAcceptanceExpired();
      toast.info("The acceptance time has passed. ChooLink will refund the customer.");
      return;
    }
    if (
      kind === "reject" ||
      kind === "cancel" ||
      kind === "attempt-failed" ||
      kind === "dispatch" ||
      kind === "complete" ||
      kind === "delivered"
    ) {
      setDialog(kind);
      return;
    }
    setRunning(kind);
    try {
      const updated = await action.mutateAsync({ type: kind } as {
        type: "accept" | "preparing" | "ready" | "redispatch";
      });
      const done =
        kind === "accept" && updated.orderNumber
          ? `Accepted. Order number ${updated.orderNumber}. Write ${updated.orderNumber} on the package.`
          : ACTION_DONE[kind];
      if (done) toast.success(done);
      if (kind !== "accept" && !order.orderNumber && updated.orderNumber) {
        toast.info(`Order number ${updated.orderNumber} is ready to write on the package.`);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try {
          const current = await query.refetch();
          if (kind === "accept" && current.data?.status === "ACCEPTED") {
            const snapshotAt = new Date(currentServerTimeMs()).toISOString();
            void acknowledge(snapshotAt).catch(() => undefined);
            return;
          }
        } catch {
          // Retain the original action error when the refetch fails.
        }
      }
      toast.error(error);
    } finally {
      setRunning(null);
    }
  }

  const showDeliveryLink =
    deliveryLink && (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERY_ATTEMPTED");
  const pulseCollectAction =
    primary === "complete" &&
    order.fulfilment === "PICKUP" &&
    order.status === "READY" &&
    running !== "complete" &&
    dialog === null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-2 md:gap-6">
      <div className="sticky top-[calc(6.75rem+env(safe-area-inset-top))] z-20 -mx-4 flex items-center justify-between gap-2 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur-sm md:top-16 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <Link
          href={"/vendor/orders" as Route}
          aria-label="Back to all orders"
          className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-[13px] leading-5 font-semibold text-navy transition-colors hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none active:scale-[0.98] motion-reduce:active:scale-100 sm:flex-initial sm:gap-2 sm:px-3 sm:text-[14px]"
        >
          <ArrowLeft size={18} strokeWidth={1.9} aria-hidden />
          <span className="truncate sm:hidden">All orders</span>
          <span className="hidden truncate sm:inline">Back to all orders</span>
        </Link>
        <Link
          href={"/vendor/orders#vendor-order-search" as Route}
          aria-label="Search other orders"
          className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-navy px-2 text-[13px] leading-5 font-semibold text-white transition-colors hover:bg-brand-navy-mid focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none active:scale-[0.98] motion-reduce:active:scale-100 sm:flex-initial sm:gap-2 sm:px-3 sm:text-[14px]"
        >
          <Search size={17} strokeWidth={1.9} aria-hidden className="shrink-0 text-gold" />
          <span className="truncate sm:hidden">Search orders</span>
          <span className="hidden truncate sm:inline">Search other orders</span>
        </Link>
      </div>

      <section
        aria-labelledby="vendor-order-title"
        className="flex flex-col gap-3 border-b border-line pb-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h1 id="vendor-order-title" className="min-w-0">
            <OrderNumber
              orderNumber={order.orderNumber}
              orderNumberDate={order.orderNumberDate}
              reference={order.code}
              size="md"
            />
          </h1>
          <span aria-live="polite">
            {acceptanceTimedOut ? (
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
          </span>
        </div>
        {order.status === "AWAITING_ACCEPTANCE" && order.acceptBy && !acceptanceExpired ? (
          <CountdownPill
            until={order.acceptBy}
            purpose="to accept this order"
            className="w-fit"
            onExpire={markAcceptanceExpired}
          />
        ) : null}
        <div className="flex justify-end">
          <LastSynced at={query.dataUpdatedAt} />
        </div>
      </section>

      {acceptanceTimedOut ? (
        <Card
          role="status"
          className="flex flex-col gap-1 border-danger/40 bg-danger-50 p-4 sm:p-5"
        >
          <h2 className="flex items-center gap-2 text-[17px] leading-6 font-bold text-danger">
            <TimerOff size={20} strokeWidth={1.8} aria-hidden />
            {acceptanceExpired ? "Acceptance time passed" : "Order timed out"}
          </h2>
          <p className="text-[15px] leading-[22px] text-ink">
            {acceptanceExpired
              ? "You can no longer accept or reject this order. ChooLink will refund the customer."
              : order.paymentStatus === "REFUNDED"
                ? "The customer's payment has been refunded to the account they paid with."
                : "ChooLink is refunding the customer's payment to the account they paid with."}
          </p>
        </Card>
      ) : null}
      {order.status === "REJECTED" && order.timedOut !== true ? (
        <FormAlert tone="info">
          {`Rejected${order.rejectionReason ? `: ${order.rejectionReason}` : ""}. ChooLink returns the payment to the customer's original account by the promised date.`}
        </FormAlert>
      ) : null}
      {order.status === "CANCELLED" ? (
        <FormAlert tone="info">
          {order.cancelledBy === "VENDOR"
            ? "You cancelled this order"
            : order.cancelledBy === "CUSTOMER"
              ? "The customer cancelled this order"
              : "This order was cancelled"}
          {order.cancellationReason ? `: ${order.cancellationReason}` : ""}.
          {order.paymentStatus !== "UNPAID"
            ? order.paymentStatus === "REFUNDED"
              ? " The customer's payment has been refunded."
              : " ChooLink will return the payment to the customer's original account by the promised date."
            : ""}
        </FormAlert>
      ) : null}
      {order.status === "COMPLETED" && order.fulfilment === "PICKUP" ? (
        <FormAlert tone="success">
          Collected
          {order.timestamps.completedAt
            ? ` at ${formatDateTime(order.timestamps.completedAt)}`
            : ""}
          .
        </FormAlert>
      ) : null}
      {suspended && order.status === "AWAITING_ACCEPTANCE" && !acceptanceExpired ? (
        <FormAlert>
          Your store is suspended, so new orders can&apos;t be accepted. Reject it so ChooLink can
          return the payment to the customer&apos;s original account by the promised date.
        </FormAlert>
      ) : null}
      {order.cancellationRequest ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-danger/30 bg-danger-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex flex-col gap-1">
            <p className="text-[15px] leading-[22px] font-bold text-danger">
              The customer asked to cancel
            </p>
            {order.cancellationRequest.reason ? (
              <p className="text-[14px] leading-5 text-danger">
                &ldquo;{order.cancellationRequest.reason}&rdquo;
              </p>
            ) : null}
          </div>
          <Button variant="secondary" className="shrink-0" onClick={() => setDialog("decide")}>
            Review request
          </Button>
        </div>
      ) : null}

      {showDeliveryLink ? <DeliveryLinkCard order={order} url={deliveryLink} /> : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,.85fr)] lg:gap-6">
        <div className="min-w-0">
          <Items order={order} />
        </div>
        <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-5 lg:gap-6">
          <Details order={order} />
        </div>
        <Card className="overflow-hidden p-0 lg:col-span-2">
          <details className="group">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none [&::-webkit-details-marker]:hidden sm:px-6">
              <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="text-[16px] leading-5 font-bold text-navy">Order activity</h2>
                <p className="text-[13px] leading-[18px] text-ink-muted">
                  Updates and important events
                </p>
              </div>
              <ChevronDown
                size={20}
                strokeWidth={1.8}
                aria-hidden
                className="shrink-0 text-ink-muted transition-transform duration-150 ease-out group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="border-t border-line px-4 py-4 sm:px-6">
              <OrderTimeline
                events={order.timeline}
                timedOut={order.timedOut === true}
                statusLabel={order.statusLabel}
              />
            </div>
          </details>
        </Card>
      </div>

      {primary ? (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:bottom-0 md:mx-0 md:rounded-2xl md:border md:px-5">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="hidden text-[13px] font-medium text-ink-muted sm:block">
              Next step for this order
            </p>
            <div
              className={cn(
                "flex flex-col gap-2 sm:w-auto sm:flex-row",
                secondary.length > 0 && "sm:flex-row-reverse",
              )}
            >
              <NetworkButton
                size="lg"
                fullWidth
                className={cn("sm:min-w-52", pulseCollectAction && "collect-order-pulse")}
                onClick={() => void run(primary)}
                loading={running === primary}
                loadingLabel={ACTION_PENDING[primary]}
                disabled={running !== null || (primary === "accept" && suspended)}
              >
                {ACTION_LABEL[primary]}
              </NetworkButton>
              {secondary.length > 0 ? (
                <div className="flex gap-2">
                  {secondary.map((kind) => (
                    <NetworkButton
                      key={kind}
                      size="lg"
                      variant={kind === "reject" || kind === "cancel" ? "outline" : "secondary"}
                      className="flex-1 sm:min-w-36"
                      onClick={() => void run(kind)}
                      loading={running === kind}
                      loadingLabel={ACTION_PENDING[kind]}
                      disabled={running !== null}
                    >
                      {ACTION_LABEL[kind]}
                    </NetworkButton>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ReasonDialog
        open={dialog === "reject"}
        onOpenChange={(open) => setDialog(open ? "reject" : null)}
        title={`Reject order ${order.code}?`}
        description="ChooLink returns the payment to the customer's original account by the promised date and tells them your reason."
        reasons={REJECT_REASONS}
        confirmLabel="Reject and refund"
        pendingLabel="Rejecting…"
        destructive
        onConfirm={async (reason) => {
          await action.mutateAsync({ type: "reject", reason });
          toast.success(
            "Order rejected. ChooLink will return the payment to the customer's original account by the promised date.",
          );
        }}
      />
      <ReasonDialog
        open={dialog === "cancel"}
        onOpenChange={(open) => setDialog(open ? "cancel" : null)}
        title={`Cancel order ${order.code}?`}
        description="ChooLink returns the payment to the customer's original account by the promised date and tells them your reason. Cancelling often hurts your store's reputation."
        reasons={CANCEL_REASONS}
        confirmLabel="Cancel and refund"
        pendingLabel="Cancelling…"
        destructive
        onConfirm={async (reason) => {
          await action.mutateAsync({ type: "cancel", reason });
          toast.success(
            "Order cancelled. ChooLink will return the payment to the customer's original account by the promised date.",
          );
        }}
      />
      <ReasonDialog
        open={dialog === "attempt-failed"}
        onOpenChange={(open) => setDialog(open ? "attempt-failed" : null)}
        title="The delivery guy couldn't deliver"
        description="The customer is told and asked to call you or update the directions. You can send it out again."
        reasons={ATTEMPT_REASONS}
        confirmLabel="Save"
        pendingLabel="Saving…"
        onConfirm={async (note) => {
          await action.mutateAsync({ type: "attempt-failed", note });
          toast.success("Saved. The customer has been told.");
        }}
      />
      <DispatchSheet
        order={order}
        vendorId={active.id}
        open={dialog === "dispatch"}
        onOpenChange={(open) => setDialog(open ? "dispatch" : null)}
        onLink={storeLink}
      />
      {dialog === "complete" ? (
        <CompleteDialog
          order={order}
          vendorId={active.id}
          open
          onOpenChange={(open) => setDialog(open ? "complete" : null)}
        />
      ) : null}
      <DeliveredDialog
        order={order}
        vendorId={active.id}
        open={dialog === "delivered"}
        onOpenChange={(open) => setDialog(open ? "delivered" : null)}
      />
      {order.cancellationRequest ? (
        <CancellationDecisionDialog
          order={order}
          vendorId={active.id}
          open={dialog === "decide"}
          onOpenChange={(open) => setDialog(open ? "decide" : null)}
        />
      ) : null}
    </div>
  );
}
