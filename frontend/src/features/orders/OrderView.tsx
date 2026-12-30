"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bike, MapPin, Phone, Store, TimerOff } from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { FoodImage } from "@/components/shared/FoodImage";
import { HandoverCode } from "@/components/shared/HandoverCode";
import { OrderNumber } from "@/components/shared/OrderNumber";
import { OrderTimeline } from "@/components/shared/OrderTimeline";
import { Price } from "@/components/shared/Price";
import { DealPrice } from "@/components/shared/DealPrice";
import { OrderReviewCard } from "./OrderReviewCard";
import { ShareLinkCard } from "@/components/shared/ShareLinkCard";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Cloche } from "@/components/ui/Cloche";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type { OrderDto } from "@/lib/api/types/order";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { RefundPromiseCard } from "./RefundPromiseCard";
import { formatPhone } from "@/lib/format/phone";
import { ThankYouComposer } from "@/features/community/ThankYouComposer";
import { CommunityOrderEditor } from "@/features/community/CommunityOrderEditor";
import { CommunityRemoveDialog } from "@/features/community/CommunityLimitActions";
import { PushPrompt } from "@/features/notifications/PushPrompt";
import { InstallCard } from "@/components/shared/InstallCard";
import { LastSynced } from "@/components/shared/LastSynced";
import { CancelOrderDialog, EditDeliverySheet } from "./OrderDialogs";
import { isActive, rememberLastOrder, useConfirmReceived, useOrder, usePayOrder } from "./hooks";
import { refundPromise, statusCopy } from "./statusCopy";
import { useSetting } from "@/lib/config/ConfigProvider";

// pickup only: reveal the collection code after the vendor accepts the order.
const CODE_STATUSES = new Set(["ACCEPTED", "PREPARING", "READY"]);
const ON_THE_WAY = new Set(["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"]);
const EDITABLE_DELIVERY = new Set([
  "AWAITING_PAYMENT",
  "AWAITING_ACCEPTANCE",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "DELIVERY_ATTEMPTED",
]);
function PayForMePanel({ order }: { order: OrderDto }) {
  const info = order.payForMe;
  if (!info) return null;
  return (
    <section aria-labelledby="pfm-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="pfm-heading" className="text-[18px] leading-6 font-bold text-navy">
          Pay for Me
        </h2>
        <StatusBadge kind="payForMe" status={info.status} />
      </div>
      <p className="-mt-2 text-[13px] leading-[18px] font-medium text-ink-muted">
        YƐ Mi CHOO…!: someone else pays for this order.
      </p>
      {info.status === "OPEN" && info.url ? (
        <>
          <CountdownPill
            until={info.expiresAt}
            purpose="before this link expires"
            className="w-fit"
          />
          <ShareLinkCard
            title="Share your link"
            url={info.url}
            message="Please help me pay for my ChooLink order:"
          />
          <p className="text-[13px] leading-[18px] text-ink-muted">
            {info.openCount > 0
              ? `Opened ${info.openCount} ${info.openCount === 1 ? "time" : "times"} so far.`
              : "Not opened yet."}
          </p>
        </>
      ) : null}
      {info.status === "PAID" ? (
        <FormAlert tone="success">
          Paid by {info.payerName ?? "someone kind"}
          {info.paidAt ? ` on ${formatDateTime(info.paidAt)}` : ""}.
        </FormAlert>
      ) : null}
      {info.status === "EXPIRED" ? (
        <FormAlert tone="info">The link expired before anyone paid. Nothing was charged.</FormAlert>
      ) : null}
    </section>
  );
}

function CommunityPanel({ order }: { order: OrderDto }) {
  const info = order.community;
  if (!info) return null;
  return (
    <section aria-labelledby="community-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="community-heading" className="text-[18px] leading-6 font-bold text-navy">
          Community request
        </h2>
        <StatusBadge kind="community" status={info.status} />
      </div>
      {info.moderationStatus !== "VISIBLE" ? (
        <FormAlert tone="info">
          Your request is hidden from the feed while ChooLink reviews it.
        </FormAlert>
      ) : null}
      {info.status === "OPEN" ? (
        <>
          <CountdownPill
            until={info.expiresAt}
            purpose="before this request closes"
            className="w-fit"
          />
          {info.someoneIsPaying ? (
            <FormAlert tone="info">Someone is paying for it right now.</FormAlert>
          ) : null}
        </>
      ) : null}
      {info.status === "FUNDED" ? (
        <FormAlert tone="success">
          Your meal is covered! Enjoy your chop. Someone made it possible.
        </FormAlert>
      ) : null}
    </section>
  );
}

function RetryPay({ order }: { order: OrderDto }) {
  const pay = usePayOrder();
  const [leaving, setLeaving] = useState(false);
  if (leaving) return <Cloche label="Taking you to Paystack…" />;
  return (
    <NetworkButton
      size="lg"
      fullWidth
      loading={pay.isPending}
      loadingLabel="Opening Paystack…"
      onClick={async () => {
        const payment = await pay.mutateAsync(order.id).catch(() => null);
        if (payment?.authorizationUrl) {
          rememberLastOrder(order.id);
          setLeaving(true);
          window.location.assign(payment.authorizationUrl);
        }
      }}
    >
      Pay {formatGhs(order.totalGhs)}
    </NetworkButton>
  );
}

/** Delivery orders: once the food is out, the buyer can confirm it arrived. */
function ReceivedButton({ order }: { order: OrderDto }) {
  const received = useConfirmReceived(order.id);
  return (
    <NetworkButton
      size="lg"
      fullWidth
      loading={received.isPending}
      loadingLabel="Saving…"
      onClick={() => void received.mutateAsync().catch(() => undefined)}
    >
      I&apos;ve received my food
    </NetworkButton>
  );
}

export function OrderView({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const reorderEnabled = useSetting("reorder.enabled", false);
  const dealsEnabled = useSetting("deals.enabled", false);
  const order = useOrder(id);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [expiredOrderId, setExpiredOrderId] = useState<string | null>(null);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [communityEditOpen, setCommunityEditOpen] = useState(params.get("editCommunity") === "1");
  const [communityRemoveOpen, setCommunityRemoveOpen] = useState(false);
  const payForMePanel = useRef<HTMLDivElement>(null);
  const wantsShare = params.get("share") === "1";
  const loaded = Boolean(order.data);

  useEffect(() => {
    if (wantsShare && loaded && order.data?.payForMe)
      payForMePanel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [wantsShare, loaded, order.data?.payForMe]);

  if (order.isPending) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }
  if (order.isError) {
    if (order.error instanceof ApiError && order.error.status === 404) {
      return (
        <EmptyState
          headingLevel={1}
          title="We can't find this order"
          description="It may belong to another account."
          action={
            <Button asChild>
              <Link href={"/orders" as Route}>Go to my orders</Link>
            </Button>
          }
        />
      );
    }
    return (
      <ErrorState
        error={order.error}
        onRetry={() => void order.refetch()}
        retrying={order.isFetching}
      />
    );
  }

  const o = order.data;
  const acceptanceExpired =
    o.status === "AWAITING_ACCEPTANCE" &&
    (o.timedOut === true || expiredOrderId === o.id);
  const acceptanceTimedOut =
    acceptanceExpired || (o.status === "REJECTED" && o.timedOut === true);
  const orderEndedWithoutFulfilment =
    acceptanceTimedOut || ["REJECTED", "CANCELLED", "EXPIRED"].includes(o.status);
  const canReorder =
    o.status === "COMPLETED" ||
    o.status === "CANCELLED" ||
    o.paymentStatus === "REFUNDED" ||
    o.paymentStatus === "PARTIALLY_REFUNDED";
  const copy = acceptanceTimedOut
    ? {
        title: "The vendor did not accept in time",
        body: o.refunds.length
          ? o.refunds.map((refund) => refundPromise([refund])).join(" ")
          : "Your payment will be returned to the account you paid with.",
      }
    : statusCopy(o);
  // No payment, no progress: until the API says PAID the page is only the payment or sharing step.
  const paid = o.paymentStatus !== "UNPAID";
  const canCancel =
    o.status === "AWAITING_PAYMENT" ||
    (paid && o.status === "AWAITING_ACCEPTANCE" && !acceptanceExpired) ||
    (paid && ["ACCEPTED", "PREPARING"].includes(o.status) && !o.cancellationRequest);
  const askOnly = o.status === "ACCEPTED" || o.status === "PREPARING";
  const canEditDelivery = paid && o.fulfilment === "DELIVERY" && EDITABLE_DELIVERY.has(o.status);
  const onTheWay = paid && o.fulfilment === "DELIVERY" && ON_THE_WAY.has(o.status);
  const canEditCommunity =
    o.paymentMode === "COMMUNITY" &&
    o.paymentStatus === "UNPAID" &&
    o.status === "AWAITING_PAYMENT" &&
    o.community?.status === "OPEN";
  const canEditPayForMe =
    o.paymentMode === "PAY_FOR_ME" &&
    o.paymentStatus === "UNPAID" &&
    o.status === "AWAITING_PAYMENT" &&
    o.payForMe?.status === "OPEN";

  function markAcceptanceExpired() {
    setExpiredOrderId(o.id);
    void order.refetch();
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <Link
        href={"/orders" as Route}
        className="w-fit text-[15px] font-semibold text-navy hover:underline"
      >
        ← All orders
      </Link>

      <Card
        className={`flex flex-col gap-3 p-4 md:p-5 ${orderEndedWithoutFulfilment ? "border-danger/40 bg-danger-50" : ""}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <OrderNumber
            orderNumber={o.orderNumber}
            orderNumberDate={o.orderNumberDate}
            reference={o.code}
            size="sm"
          />
          {acceptanceTimedOut ? (
            <Badge tone="danger" className="normal-case">
              <TimerOff size={13} strokeWidth={1.8} aria-hidden /> Time up
            </Badge>
          ) : (
            <StatusBadge
              kind="order"
              status={o.status}
              timedOut={o.timedOut === true}
              statusLabel={o.statusLabel}
            />
          )}
        </div>
        <h1
          aria-live="polite"
          className={`text-[22px] leading-7 font-bold ${orderEndedWithoutFulfilment ? "text-danger" : "text-navy"}`}
        >
          {copy.title}
        </h1>
        <p className="text-[15px] leading-[22px] text-ink">{copy.body}</p>
        {orderEndedWithoutFulfilment ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-danger/20 pt-3 text-[14px] leading-5">
            <span className="font-semibold text-ink">{o.vendor.name}</span>
            <span className="flex items-center gap-1.5 text-ink-muted">
              Order total <Price value={o.totalGhs} size="inline" />
            </span>
          </div>
        ) : null}
        {o.status === "AWAITING_PAYMENT" && o.paymentExpiresAt ? (
          <CountdownPill
            until={o.paymentExpiresAt}
            purpose="to pay for this order"
            className="w-fit"
            onExpire={() => void order.refetch()}
          />
        ) : null}
        {o.status === "AWAITING_ACCEPTANCE" && o.acceptBy && !acceptanceExpired ? (
          <CountdownPill
            until={o.acceptBy}
            purpose="for the vendor to accept"
            className="w-fit"
            onExpire={markAcceptanceExpired}
          />
        ) : null}
        {paid && o.cancellationRequest && isActive(o.status) ? (
          <FormAlert tone="info">
            You asked to cancel. {o.vendor.name} will decide shortly; you are refunded if they
            agree.
          </FormAlert>
        ) : null}
        {o.status === "AWAITING_PAYMENT" && o.paymentMode === "SELF" ? (
          <RetryPay order={o} />
        ) : null}
      </Card>

      {reorderEnabled && canReorder ? (
        <Button asChild variant="outline" className="w-fit">
          <Link href={`/orders/${encodeURIComponent(o.id)}/reorder` as Route}>Order again</Link>
        </Button>
      ) : null}

      <LastSynced at={order.dataUpdatedAt} />
      {paid && isActive(o.status) && !orderEndedWithoutFulfilment ? (
        <PushPrompt where="order" />
      ) : null}
      <InstallCard />
      {!orderEndedWithoutFulfilment ? <OrderReviewCard order={o} /> : null}

      {!orderEndedWithoutFulfilment ? <ThankYouComposer order={o} /> : null}

      {paid && o.fulfilment === "PICKUP" && o.handoverCode && CODE_STATUSES.has(o.status) ? (
        <HandoverCode
          code={o.handoverCode}
          orderNumber={o.orderNumber}
          orderNumberDate={o.orderNumberDate}
          reference={o.code}
          ready={o.status === "READY"}
        />
      ) : null}

      {onTheWay ? (
        <Card className="flex flex-col gap-3 p-4">
          {o.delivery?.deliveryGuyName || o.delivery?.deliveryGuyPhone ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">
                  Your delivery guy
                </p>
                <p className="text-[15px] font-semibold text-navy">
                  {o.delivery.deliveryGuyName ?? "On the way"}
                </p>
              </div>
              {o.delivery.deliveryGuyPhone ? (
                <Button asChild variant="outline">
                  <a href={`tel:${o.delivery.deliveryGuyPhone}`}>
                    <Phone size={18} strokeWidth={1.75} aria-hidden />
                    Call {formatPhone(o.delivery.deliveryGuyPhone)}
                  </a>
                </Button>
              ) : null}
            </div>
          ) : null}
          <ReceivedButton order={o} />
        </Card>
      ) : null}

      {!orderEndedWithoutFulfilment && o.payForMe ? (
        <div ref={payForMePanel} className="scroll-mt-24">
          <Card className="flex flex-col gap-3 p-4 md:p-5">
            <PayForMePanel order={o} />
          </Card>
        </div>
      ) : null}
      {!orderEndedWithoutFulfilment && o.community ? (
        <Card className="flex flex-col gap-3 p-4 md:p-5">
          <CommunityPanel order={o} />
        </Card>
      ) : null}
      {canEditCommunity || canEditPayForMe ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCommunityEditOpen(true)}>
            {canEditCommunity ? "Edit request" : "Edit meal"}
          </Button>
          {canEditCommunity ? (
            <Button
              variant="ghost"
              className="text-danger"
              onClick={() => setCommunityRemoveOpen(true)}
            >
              Remove request
            </Button>
          ) : (
            <Button variant="ghost" className="text-danger" onClick={() => setCancelOpen(true)}>
              Cancel order
            </Button>
          )}
        </div>
      ) : null}

      {!orderEndedWithoutFulfilment ? (
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] leading-6 font-bold text-navy">{o.vendor.name}</h2>
          <Badge tone="neutral" className="normal-case">
            {o.fulfilment === "PICKUP" ? (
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
        <ul className="flex flex-col gap-3">
          {o.items.map((line, i) => (
            <li key={`${line.mealId}-${i}`} className="flex gap-3">
              <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-navy-50">
                <FoodImage src={line.imageUrl} sizes="56px" />
              </div>
              <div className="flex min-w-0 flex-1 justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-ink">
                    {line.quantity} × {line.mealName}
                  </p>
                  {line.extras.length > 0 ? (
                    <p className="text-[13px] leading-[18px] text-ink-muted">
                      {line.extras
                        .map((e) =>
                          e.quantity > 1 ? `${e.quantity} × ${e.displayName}` : e.displayName,
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                  {dealsEnabled && line.deal ? (
                    <DealPrice
                      priceGhs={line.unitPriceGhs}
                      deal={line.deal}
                      size="inline"
                      className="mt-1"
                    />
                  ) : null}
                </div>
                <span className="shrink-0 text-[15px] tabular-nums">
                  {formatGhs(line.lineTotalGhs)}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-1 border-t border-line pt-3 text-[15px]">
          <div className="flex justify-between">
            <dt className="text-ink-muted">Food</dt>
            <dd className="tabular-nums">{formatGhs(o.itemsSubtotalGhs)}</dd>
          </div>
          {o.fulfilment === "DELIVERY" ? (
            <div className="flex justify-between">
              <dt className="text-ink-muted">
                Delivery{o.delivery?.zone ? ` · ${o.delivery.zone}` : ""}
              </dt>
              <dd className="tabular-nums">{formatGhs(o.deliveryFeeGhs)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <dt className="font-semibold text-navy">Total</dt>
            <dd>
              <Price value={o.totalGhs} size="detail" />
            </dd>
          </div>
          <div className="flex justify-between text-[13px] leading-[18px]">
            <dt className="text-ink-muted">Payment</dt>
            <dd>
              <StatusBadge kind="orderPayment" status={o.paymentStatus} />
            </dd>
          </div>
        </dl>
        {paid && o.fulfilment === "DELIVERY" && o.delivery ? (
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <p className="flex items-start gap-2 text-[15px] text-ink">
              <MapPin
                size={18}
                strokeWidth={1.75}
                aria-hidden
                className="mt-0.5 shrink-0 text-navy"
              />
              <span>
                {[o.delivery.area, o.delivery.town].filter(Boolean).join(", ")}
                {o.delivery.landmark ? (
                  <span className="block text-[13px] leading-[18px] text-ink-muted">
                    {o.delivery.landmark}
                  </span>
                ) : null}
              </span>
            </p>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              {o.recipientName} · {formatPhone(o.recipientPhone)}
            </p>
            {canEditDelivery ? (
              <Button variant="link" className="w-fit" onClick={() => setDeliveryOpen(true)}>
                Change delivery details
              </Button>
            ) : null}
          </div>
        ) : null}
        {o.customerNote ? (
          <p className="border-t border-line pt-3 text-[15px] text-ink">Note: {o.customerNote}</p>
        ) : null}
      </Card>
      ) : null}

      {!orderEndedWithoutFulfilment ? <RefundPromiseCard refunds={o.refunds} /> : null}

      {paid && !orderEndedWithoutFulfilment ? (
        <Card className="p-4 md:p-5">
          <h2 className="mb-3 text-[18px] leading-6 font-bold text-navy">Progress</h2>
          <OrderTimeline
            events={o.timeline}
            timedOut={o.timedOut === true}
            statusLabel={o.statusLabel}
          />
        </Card>
      ) : null}

      {canCancel ? (
        <Button variant="outline" onClick={() => setCancelOpen(true)}>
          {askOnly ? "Ask to cancel" : "Cancel order"}
        </Button>
      ) : null}

      <CancelOrderDialog order={o} open={cancelOpen} onOpenChange={setCancelOpen} />
      {communityEditOpen ? (
        <CommunityOrderEditor
          key={id}
          order={o}
          open
          onOpenChange={(open) => {
            setCommunityEditOpen(open);
            if (!open && params.get("editCommunity") === "1") {
              router.replace(`/orders/${id}` as Route, { scroll: false });
            }
          }}
          onRemovePost={() => {
            setCommunityEditOpen(false);
            if (o.paymentMode === "COMMUNITY") {
              if (params.get("editCommunity") === "1") {
                router.replace(`/orders/${id}` as Route, { scroll: false });
              }
              setCommunityRemoveOpen(true);
            } else {
              setCancelOpen(true);
            }
          }}
        />
      ) : null}
      <CommunityRemoveDialog
        orderId={o.id}
        communityId={o.community?.id}
        open={communityRemoveOpen}
        onOpenChange={setCommunityRemoveOpen}
      />
      {canEditDelivery ? (
        <EditDeliverySheet
          key={deliveryOpen ? "open" : "closed"}
          order={o}
          open={deliveryOpen}
          onOpenChange={setDeliveryOpen}
        />
      ) : null}
    </div>
  );
}
