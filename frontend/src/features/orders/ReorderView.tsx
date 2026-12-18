"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCartVendor } from "@/features/cart/hooks";
import { useCartStore, type CartExtra, type CartVendor, type NewCartLine } from "@/features/cart/store";
import { useSetting } from "@/lib/config/ConfigProvider";
import type { Fulfilment, QuoteDto } from "@/lib/api/types/order";
import type { ReorderDto } from "@/lib/api/types/engagement";
import { vendorHref } from "@/lib/routes";
import { startNavigationProgress } from "@/components/shared/NavigationProgress";
import { useQuery } from "@tanstack/react-query";
import { Spinner } from "@/components/ui/Spinner";
import { DealPrice } from "@/components/shared/DealPrice";

function reorderKey(id: string) {
  return ["orders", "reorder", id] as const;
}

function cartLines(data: ReorderDto): NewCartLine[] {
  if (!data.cart) return [];
  return data.cart.items.flatMap((item, index) => {
    const line = data.lines[index];
    if (!line) return [];
    const extras: CartExtra[] = line.extras.map((extra) => ({
      extraId: extra.extraId,
      optionId: extra.optionId,
      name: extra.name,
      displayName: extra.optionLabel ? `${extra.name} (${extra.optionLabel})` : extra.name,
      priceGhs: extra.unitPriceGhs,
      quantity: extra.quantity,
    }));
    return [
      {
        mealId: item.mealId,
        name: line.name,
        imageUrl: line.imageUrl,
        unitPriceGhs: line.unitPriceGhs,
        quantity: item.quantity,
        extras,
      },
    ];
  });
}

export function ReorderView({ orderId }: { orderId: string }) {
  const router = useRouter();
  const enabled = useSetting("reorder.enabled", false);
  const dealsEnabled = useSetting("deals.enabled", false);
  const cartHydrated = useCartStore((state) => state.hydrated);
  const reorder = useQuery({
    queryKey: reorderKey(orderId),
    enabled,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      (await api.post<ReorderDto>(`orders/${encodeURIComponent(orderId)}/reorder`, { signal })).data,
    refetchOnWindowFocus: false,
  });
  const [removedIndexes, setRemovedIndexes] = useState<number[]>([]);
  const [fulfilmentOverride, setFulfilmentOverride] = useState<Fulfilment | null>(null);
  const [deliveryZoneOverride, setDeliveryZoneOverride] = useState<string | null | undefined>(
    undefined,
  );
  const fulfilment =
    fulfilmentOverride ??
    reorder.data?.cart?.fulfilment ??
    reorder.data?.fulfilment ??
    "PICKUP";
  const deliveryZoneId =
    deliveryZoneOverride !== undefined
      ? deliveryZoneOverride
      : (reorder.data?.cart?.deliveryZoneId ?? reorder.data?.deliveryZoneId ?? null);
  const selectionReady = Boolean(reorder.data?.cart);

  const vendor = reorder.data?.vendor ?? null;
  const vendorQuery = useCartVendor(vendor?.slug ?? null, enabled);
  const selectedCart = useMemo(() => {
    if (!reorder.data?.cart) return null;
    return {
      ...reorder.data.cart,
      fulfilment,
      deliveryZoneId: fulfilment === "DELIVERY" ? deliveryZoneId : null,
      items: reorder.data.cart.items.filter((_, index) => !removedIndexes.includes(index)),
    };
  }, [deliveryZoneId, fulfilment, removedIndexes, reorder.data]);
  const needsZone = selectedCart?.fulfilment === "DELIVERY" && !selectedCart.deliveryZoneId;
  const quote = useQuery({
    queryKey: ["orders", "reorder-quote", orderId, selectedCart],
    enabled: Boolean(enabled && selectionReady && selectedCart && selectedCart.items.length > 0 && !needsZone),
    queryFn: async ({ signal }) =>
      (await api.post<QuoteDto>("orders/quote", { body: selectedCart, signal })).data,
    staleTime: 0,
  });

  useEffect(() => {
    if (!enabled) router.replace("/");
  }, [enabled, router]);

  if (!enabled) return null;
  if (reorder.isPending) return <Skeleton className="mx-auto h-80 w-full max-w-3xl rounded-2xl" />;
  if (reorder.isError) {
    return (
      <ErrorState
        error={reorder.error}
        onRetry={() => void reorder.refetch()}
        retrying={reorder.isFetching}
      />
    );
  }

  const data = reorder.data;
  const firstNotice = data.changes[0] ?? data.removed[0]?.message ?? data.problems[0]?.message;
  if (!data.cart) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <EmptyState
          title="This order can’t be placed again"
          description={firstNotice ?? "There are no orderable meals in this order right now."}
          action={
            data.vendor ? (
              <Button asChild variant="outline">
                <Link href={vendorHref(data.vendor.slug)}>Visit the store</Link>
              </Button>
            ) : (
              <Button asChild variant="outline">
                <Link href={"/explore" as Route}>Explore meals</Link>
              </Button>
            )
          }
        />
      </div>
    );
  }

  if (!data.vendor) {
    return (
      <EmptyState
        title="This store is no longer available"
        description={firstNotice ?? "We couldn’t find the store for this order."}
        action={
          <Button asChild variant="outline">
            <Link href={"/explore" as Route}>Explore meals</Link>
          </Button>
        }
      />
    );
  }

  const currentVendor = vendorQuery.data?.vendor;
  const activeZones = vendorQuery.data?.zones.filter((zone) => zone.isActive) ?? [];
  const lines = data.lines;
  const cartContents = cartLines(data);
  const remaining = cartContents.filter((_, index) => !removedIndexes.includes(index));
  const hasUnresolvedLine = lines.some(
    (line, index) =>
      !removedIndexes.includes(index) && line.status !== "OK",
  );
  const reviewChanged =
    removedIndexes.length > 0 ||
    fulfilment !== data.fulfilment ||
    deliveryZoneId !== data.deliveryZoneId;
  const canContinue =
    Boolean(quote.data?.canOrder) &&
    (data.canCheckout || reviewChanged) &&
    !quote.isError &&
    !quote.isPending &&
    !quote.isFetching &&
    !hasUnresolvedLine &&
    !needsZone &&
    Boolean(currentVendor) &&
    !vendorQuery.isError &&
    selectionReady &&
    cartHydrated;

  function removeLine(index: number) {
    setRemovedIndexes((current) => [...new Set([...current, index])]);
  }

  function continueToCheckout() {
    if (!canContinue || !currentVendor || !selectedCart) return;
    const cartVendor: CartVendor = {
      id: currentVendor.id,
      name: currentVendor.name,
      slug: currentVendor.slug,
      pickupEnabled: currentVendor.pickupEnabled,
      deliveryEnabled: currentVendor.deliveryEnabled,
    };
    useCartStore.getState().replaceWith(cartVendor, remaining, fulfilment, deliveryZoneId);
    startNavigationProgress();
    router.push("/checkout" as Route);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-gold-700 uppercase">
          Reorder review
        </p>
        <h1 className="text-[26px] leading-8 font-extrabold tracking-[-0.02em] text-navy">
          Order again from {data.vendor.name}
        </h1>
      </header>

      {data.removed.length || data.changes.length ? (
        <FormAlert tone="info">
          <ul className="flex flex-col gap-1">
            {data.removed.map((item, index) => (
              <li key={`${item.mealId}:${index}`}>{item.message}</li>
            ))}
            {data.changes.map((change, index) => (
              <li key={`change:${index}`}>{change}</li>
            ))}
          </ul>
        </FormAlert>
      ) : null}

      <Card className="flex flex-col gap-3 p-4 sm:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Review your meals</h2>
        <ul className="flex flex-col divide-y divide-line">
          {lines.map((line, index) => {
            const removed = removedIndexes.includes(index);
            return (
              <li
                key={`${line.mealId}:${index}`}
                className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between ${removed ? "opacity-55" : ""}`}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy">
                    {line.quantity} × {line.name}
                  </p>
                  {line.extras.length > 0 ? (
                    <ul className="mt-1 flex flex-col gap-0.5 text-[13px] leading-[18px] text-ink-muted">
                      {line.extras.map((extra, extraIndex) => (
                        <li key={`${extra.extraId}:${extra.optionId}:${extraIndex}`}>
                          {extra.quantity} × {extra.name}
                          {extra.optionLabel ? ` (${extra.optionLabel})` : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {line.priceChange ? (
                    <p className="mt-1 text-[13px] font-medium text-ink-muted">
                      Was GH₵{line.previousUnitTotalGhs}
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
                  {dealsEnabled && line.dealNote ? (
                    <p className="mt-1 rounded-md bg-warning-50 px-2 py-1 text-[12px] leading-4 font-medium text-warning">
                      {line.dealNote}
                    </p>
                  ) : null}
                  {line.status !== "OK" ? (
                    <p className="mt-1 text-[13px] font-bold text-danger">
                      Not available now
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <p className="text-[15px] font-bold text-navy tabular-nums">
                    GH₵{line.lineTotalGhs}
                  </p>
                  {line.status !== "OK" && !removed ? (
                    <Button variant="outline" size="sm" onClick={() => removeLine(index)}>
                      Remove
                    </Button>
                  ) : removed ? (
                    <span className="text-[13px] font-semibold text-ink-muted">Removed</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {data.needsDeliveryArea ? (
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <h2 className="text-[17px] leading-6 font-bold text-navy">Choose how to receive this order</h2>
          {vendorQuery.isPending ? (
            <Skeleton className="h-12 rounded-lg" />
          ) : vendorQuery.isError ? (
            <ErrorState
              error={vendorQuery.error}
              onRetry={() => void vendorQuery.refetch()}
              retrying={vendorQuery.isFetching}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {currentVendor?.pickupEnabled ? (
                <Button
                  variant={fulfilment === "PICKUP" ? "primary" : "outline"}
                  onClick={() => {
                    setFulfilmentOverride("PICKUP");
                    setDeliveryZoneOverride(null);
                  }}
                >
                  Pickup
                </Button>
              ) : null}
              {currentVendor?.deliveryEnabled ? (
                <Button
                  variant={fulfilment === "DELIVERY" ? "primary" : "outline"}
                  onClick={() => setFulfilmentOverride("DELIVERY")}
                >
                  Delivery
                </Button>
              ) : null}
            </div>
          )}
          {fulfilment === "DELIVERY" ? (
            vendorQuery.isPending ? (
              <Skeleton className="h-12 rounded-lg" />
            ) : activeZones.length > 0 ? (
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">
                Delivery area
                <select
                  value={deliveryZoneId ?? ""}
                  onChange={(event) => setDeliveryZoneOverride(event.target.value || null)}
                  className="h-12 rounded-lg border border-line bg-white px-3 text-[15px] font-medium text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  <option value="">Choose a delivery area</option>
                  {activeZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <FormAlert tone="info">
                This store has no delivery areas available. Choose pickup if the store offers it.
              </FormAlert>
            )
          ) : null}
        </Card>
      ) : null}

      {vendorQuery.isError && !data.needsDeliveryArea ? (
        <ErrorState
          error={vendorQuery.error}
          onRetry={() => void vendorQuery.refetch()}
          retrying={vendorQuery.isFetching}
        />
      ) : null}

      {remaining.length === 0 ? (
        <FormAlert tone="info">
          No meals remain in this review. Visit the store to choose from its current menu.
        </FormAlert>
      ) : null}

      {quote.isError ? (
        <ErrorState error={quote.error} onRetry={() => void quote.refetch()} />
      ) : quote.data && !quote.data.canOrder ? (
        <FormAlert tone="error">
          {quote.data.problems.map((problem) => problem.message).join(" ")}
        </FormAlert>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button onClick={continueToCheckout} disabled={!canContinue}>
          {quote.isFetching ? (
            <>
              <Spinner className="size-4" />
              Checking your cart…
            </>
          ) : (
            "Continue to checkout"
          )}
        </Button>
        <Link
          href={vendorHref(data.vendor.slug)}
          className="w-fit self-center text-[14px] font-semibold text-navy underline underline-offset-2"
        >
          View {data.vendor.name}
        </Link>
      </div>
    </div>
  );
}
