"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Bike, Clock3, PackageCheck, Star, Store } from "lucide-react";
import { FoodImage } from "@/components/shared/FoodImage";
import { OrderNumber } from "@/components/shared/OrderNumber";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import type { OrderSummaryDto } from "@/lib/api/types/order";
import { formatRelative } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useOrders } from "./hooks";

function itemsSummary(order: OrderSummaryDto) {
  const names = order.items.map((i) =>
    i.quantity > 1 ? `${i.quantity} × ${i.mealName}` : i.mealName,
  );
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
    : names.join(", ");
}

function acceptanceTimePassed(order: OrderSummaryDto, now: number | null) {
  return (
    order.status === "AWAITING_ACCEPTANCE" &&
    order.acceptBy !== null &&
    now !== null &&
    Date.parse(order.acceptBy) <= now
  );
}

function OrderList({
  active,
  page,
  onPage,
  reviewsEnabled,
}: {
  active: boolean;
  page: number;
  onPage: (page: number) => void;
  reviewsEnabled: boolean;
}) {
  const orders = useOrders(active, page);
  const now = useNowMinute();
  const reorderEnabled = useSetting("reorder.enabled", false);

  if (orders.isPending) {
    return (
      <ul
        aria-busy="true"
        className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-3 shadow-card sm:p-4"
      >
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i}>
            <Skeleton className="h-28 rounded-xl" />
          </li>
        ))}
      </ul>
    );
  }
  if (orders.isError)
    return (
      <ErrorState
        error={orders.error}
        onRetry={() => void orders.refetch()}
        retrying={orders.isFetching}
      />
    );
  const items = orders.data.data;
  if (items.length === 0) {
    return (
      <EmptyState
        title={active ? "No orders in progress" : "No past orders yet"}
        description={
          active
            ? "When you order, you can follow it here."
            : "Finished, cancelled and expired orders appear here."
        }
        action={
          <Button asChild variant="outline">
            <Link href={"/explore" as Route}>Explore meals</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-3 shadow-card sm:gap-5 sm:p-5">
      <ul className="flex flex-col gap-3">
        {items.map((order) => (
          <li key={order.id}>
            <div className="flex flex-col gap-2">
              <Link
                href={`/orders/${order.id}` as Route}
                className="group/order flex items-center gap-3 rounded-xl border border-line bg-surface p-3 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-navy/40 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none sm:gap-4 sm:p-4"
              >
                <div className="relative size-[72px] shrink-0 overflow-hidden rounded-xl bg-navy-50 sm:size-20">
                  <FoodImage
                    src={order.items[0]?.imageUrl}
                    sizes="(min-width: 640px) 80px, 72px"
                    className="transition-transform duration-300 group-hover/order:scale-105"
                  />
                  <span className="absolute right-1 bottom-1 grid size-6 place-items-center rounded-full border border-line/70 bg-surface/90 text-navy shadow-card">
                    {order.fulfilment === "DELIVERY" ? (
                      <Bike size={13} strokeWidth={1.8} aria-hidden />
                    ) : (
                      <Store size={13} strokeWidth={1.8} aria-hidden />
                    )}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="line-clamp-1 text-[14px] leading-5 font-bold text-navy sm:text-[15px]">
                      {order.vendor.name}
                    </p>
                    <StatusBadge
                      kind="order"
                      status={order.status}
                      timedOut={order.timedOut === true || acceptanceTimePassed(order, now)}
                      statusLabel={order.statusLabel}
                    />
                  </div>
                  <p className="line-clamp-2 text-[14px] leading-5 font-semibold text-ink sm:text-[15px]">
                    {itemsSummary(order)}
                  </p>
                  {reviewsEnabled && order.status === "COMPLETED" ? (
                    <span className="inline-flex items-center gap-1 text-[12px] leading-4 font-bold text-navy">
                      <Star size={13} fill="currentColor" strokeWidth={1.5} className="text-gold-600" aria-hidden />
                      Rate your order
                    </span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 font-medium text-ink-muted tabular-nums">
                      <OrderNumber
                        orderNumber={order.orderNumber}
                        orderNumberDate={order.orderNumberDate}
                        reference={order.code}
                        size="sm"
                      />
                      {now !== null ? (
                        <>
                          <span aria-hidden>·</span>
                          <Clock3 size={13} strokeWidth={1.8} aria-hidden className="shrink-0" />
                          <span>{formatRelative(order.timestamps.createdAt, new Date(now))}</span>
                        </>
                      ) : null}
                    </p>
                    <span className="text-[15px] leading-5 font-extrabold text-navy tabular-nums">
                      {formatGhs(order.totalGhs)}
                    </span>
                  </div>
                </div>
                <ArrowRight
                  size={19}
                  strokeWidth={1.8}
                  aria-hidden
                  className="shrink-0 text-ink-muted transition-transform group-hover/order:translate-x-0.5 group-hover/order:text-navy"
                />
              </Link>
              {reorderEnabled &&
              !active &&
              (order.status === "COMPLETED" ||
                order.status === "CANCELLED" ||
                order.paymentStatus === "REFUNDED" ||
                order.paymentStatus === "PARTIALLY_REFUNDED") ? (
                <Button asChild variant="outline" size="sm" className="w-fit self-end">
                  <Link href={`/orders/${encodeURIComponent(order.id)}/reorder` as Route}>
                    Order again
                  </Link>
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {orders.data.meta ? (
        <Pagination meta={orders.data.meta} onPageChange={onPage} disabled={orders.isFetching} />
      ) : null}
    </div>
  );
}

export function OrdersView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const searchKey = params.toString();
  const [optimisticTab, setOptimisticTab] = useState<{
    searchKey: string;
    value: "active" | "past";
  } | null>(null);
  const reviewsEnabled = useSetting("reviews.enabled", false);
  const urlTab = params.get("tab") === "past" ? "past" : "active";
  const tab = optimisticTab?.searchKey === searchKey ? optimisticTab.value : urlTab;
  const page = Math.max(1, Number(params.get("page")) || 1);

  const go = (nextTab: string, nextPage: number) => {
    const next = nextTab === "past" ? "past" : "active";
    setOptimisticTab({ searchKey, value: next });
    const query = new URLSearchParams();
    if (next === "past") query.set("tab", "past");
    if (nextPage > 1) query.set("page", String(nextPage));
    const qs = query.toString();
    router.push((qs ? `${pathname}?${qs}` : pathname) as Route, { scroll: false });
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 md:gap-8">
      <section
        aria-labelledby="orders-title"
        className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid p-4 text-white shadow-raised sm:p-6 md:rounded-3xl md:p-8"
      >
        <div
          aria-hidden
          className="animate-hero-float pointer-events-none absolute -top-16 -right-8 size-56 rounded-full bg-gold/15 blur-3xl"
        />
        <div
          aria-hidden
          className="animate-hero-float-slow pointer-events-none absolute -top-20 -right-8 size-64 rounded-full border border-gold/20 sm:size-80"
        />
        <div className="relative z-10 flex items-center gap-3.5 sm:items-start sm:gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-gold/30 bg-white/10 text-gold sm:size-14">
            <PackageCheck size={24} strokeWidth={1.7} aria-hidden />
          </span>
          <div className="flex flex-col gap-1 sm:gap-2">
            <p className="text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase sm:text-[12px]">
              Your ChooLink orders
            </p>
            <h1
              id="orders-title"
              className="text-[22px] leading-7 font-extrabold tracking-[-0.03em] text-white sm:text-[34px] sm:leading-10"
            >
              Every meal, all in one place.
            </h1>
            <p className="hidden max-w-xl text-[14px] leading-[21px] text-white/80 sm:block sm:text-[15px] sm:leading-[22px]">
              Follow an order in progress or revisit meals you have ordered before.
            </p>
          </div>
        </div>
      </section>
      <div className="rounded-2xl border border-line bg-white p-3 shadow-card sm:p-5">
        <Tabs
          label="Orders"
          value={tab}
          onValueChange={(value) => go(value, 1)}
          items={[
            {
              value: "active",
              label: "Active",
              content:
                tab === "active" ? (
                  <OrderList
                    active
                    page={page}
                    onPage={(p) => go("active", p)}
                    reviewsEnabled={reviewsEnabled}
                  />
                ) : null,
            },
            {
              value: "past",
              label: "Past",
              content:
                tab === "past" ? (
                  <OrderList
                    active={false}
                    page={page}
                    onPage={(p) => go("past", p)}
                    reviewsEnabled={reviewsEnabled}
                  />
                ) : null,
            },
          ]}
        />
      </div>
    </div>
  );
}
