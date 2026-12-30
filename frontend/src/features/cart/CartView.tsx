"use client";

import Link from "next/link";
import type { Route } from "next";
import { Bike, ShoppingBag, Store, Trash2 } from "lucide-react";
import { FoodImage } from "@/components/shared/FoodImage";
import { Price } from "@/components/shared/Price";
import { DealPrice } from "@/components/shared/DealPrice";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/FormAlert";
import { IconButton } from "@/components/ui/IconButton";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type { QuoteDto, QuoteProblem } from "@/lib/api/types/order";
import { vendorHref } from "@/lib/routes";
import { describeOpening, nextOpening } from "@/lib/format/hours";
import { formatGhs } from "@/lib/format/money";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { mealHref } from "@/lib/routes";
import { useCart, useCartVendor, useQuote } from "./hooks";
import { MAX_LINE_QUANTITY, useCartStore, type CartLine } from "./store";

type Props = {
  /** Called when a link inside the cart is followed, so a drawer can close. */
  onNavigate?: () => void;
};

function lineProblems(problems: readonly QuoteProblem[], line: CartLine) {
  return problems.filter(
    (p) =>
      p.mealId === line.mealId && (!p.extraId || line.extras.some((e) => e.extraId === p.extraId)),
  );
}

export function CartView({ onNavigate }: Props) {
  const dealsEnabled = useSetting("deals.enabled", false);
  const cart = useCart();
  const {
    quote,
    isChecking,
    signedIn,
    signedInKnown,
    needsZone,
    error,
    refetch,
    unresolvedLineIds,
  } = useQuote({ fresh: true });
  const vendorQuery = useCartVendor(cart.vendorSlug);
  const now = useNowMinute();

  if (!cart.hydrated) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <EmptyState
        title="Your order is empty"
        description="Add something delicious and it will wait for you here."
        action={
          <Button asChild onClick={onNavigate}>
            <Link href={"/explore" as Route}>Explore meals</Link>
          </Button>
        }
      />
    );
  }

  const vendor = vendorQuery.data?.vendor;
  const zones = vendorQuery.data?.zones ?? [];
  const canPickup = vendor?.pickupEnabled ?? true;
  const canDeliver = vendor?.deliveryEnabled ?? false;
  const selectedZone = zones.find((z) => z.id === cart.deliveryZoneId);
  const closedNote =
    vendor && now !== null && vendor.availability === "OUTSIDE_HOURS"
      ? (() => {
          const next = nextOpening(vendor.hours, new Date(now));
          return next ? `Closed now · ${describeOpening(next)}` : null;
        })()
      : null;

  const generalProblems = quote?.problems.filter((p) => !p.mealId) ?? [];
  const blocked = !quote || !quote.canOrder || isChecking;
  const store = useCartStore.getState;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-0.5">
        <p className="text-[13px] leading-[18px] font-medium text-ink-muted">Your order from</p>
        <p className="text-[18px] leading-6 font-bold text-navy">
          {cart.vendorSlug ? (
            <Link
              href={vendorHref(cart.vendorSlug)}
              onClick={onNavigate}
              className="hover:underline"
            >
              {cart.vendorName}
            </Link>
          ) : (
            cart.vendorName
          )}
        </p>
      </div>

      {canPickup && canDeliver ? (
        <RadioCardGroup
          label="Pickup or delivery"
          columns={2}
          value={cart.fulfilment ?? "PICKUP"}
          onValueChange={(value) => store().setFulfilment(value as "PICKUP" | "DELIVERY")}
          options={[
            {
              value: "PICKUP",
              label: "Pickup",
              icon: <Store size={20} strokeWidth={1.75} aria-hidden />,
            },
            {
              value: "DELIVERY",
              label: "Delivery",
              icon: <Bike size={20} strokeWidth={1.75} aria-hidden />,
            },
          ]}
        />
      ) : null}

      {cart.fulfilment === "DELIVERY" ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="cart-zone" className="text-[13px] leading-[18px] font-semibold text-ink">
            Delivery area
          </label>
          <Select
            id="cart-zone"
            value={cart.deliveryZoneId ?? undefined}
            onValueChange={(value) => store().setDeliveryZone(value)}
            placeholder={vendorQuery.isPending ? "Loading areas…" : "Choose where to deliver"}
            options={zones.map((z) => ({
              value: z.id,
              label: `${z.name} · ${formatGhs(z.feeGhs)} delivery`,
            }))}
          />
          {selectedZone && selectedZone.minOrderGhs !== "0.00" ? (
            <p className="text-[13px] leading-[18px] font-medium text-ink-muted">
              Minimum order for {selectedZone.name} is {formatGhs(selectedZone.minOrderGhs)}.
            </p>
          ) : null}
          {needsZone ? (
            <p className="text-[13px] leading-[18px] font-medium text-warning">
              Choose a delivery area to see your total.
            </p>
          ) : null}
        </div>
      ) : null}

      {closedNote ? <FormAlert tone="info">{closedNote}</FormAlert> : null}
      {generalProblems.map((p) => (
        <FormAlert key={`${p.code}-${p.message}`}>{p.message}</FormAlert>
      ))}

      <ul className="flex flex-col divide-y divide-line">
        {cart.lines.map((line, index) => {
          const problems = quote ? lineProblems(quote.problems, line) : [];
          const quoted = quote?.lines[index];
          const needsOptionChoice = unresolvedLineIds.includes(line.lineId);
          return (
            <li key={line.lineId} className="flex flex-col gap-2 py-3 first:pt-0">
              <div className="flex gap-3">
                <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-navy-50">
                  <FoodImage src={line.imageUrl} sizes="64px" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="line-clamp-2 text-[15px] leading-5 font-semibold text-ink">
                    {line.name}
                  </p>
                  {line.extras.length > 0 ? (
                    <p className="text-[13px] leading-[18px] font-medium text-ink-muted">
                      {line.extras
                        .map((e) =>
                          e.quantity > 1
                            ? `${e.quantity} × ${e.displayName ?? e.name}`
                            : (e.displayName ?? e.name),
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                  {needsOptionChoice ? (
                    <p className="text-[13px] leading-[18px] font-semibold text-danger">
                      This saved item needs a price option. Remove it, then choose the extra again.
                    </p>
                  ) : null}
                  {quoted ? (
                    <>
                      {dealsEnabled && (quoted.deal || quoted.dealNote) ? (
                        <DealPrice
                          priceGhs={quoted.unitPriceGhs}
                          deal={quoted.deal}
                          size="inline"
                        />
                      ) : null}
                      <Price value={quoted.lineTotalGhs} size="card" />
                      {dealsEnabled && quoted.dealNote ? (
                        <p
                          role="status"
                          className="rounded-md bg-warning-50 px-2 py-1 text-[12px] leading-4 font-medium text-warning"
                        >
                          {quoted.dealNote}
                        </p>
                      ) : null}
                    </>
                  ) : line.quantity > 1 ? (
                    <p className="text-[13px] leading-[18px] font-medium text-ink-muted">
                      {formatGhs(line.unitPriceGhs)} each
                    </p>
                  ) : null}
                </div>
              </div>
              {problems.map((p, i) => (
                <p
                  key={`${p.code}-${i}`}
                  role="alert"
                  className="text-[13px] leading-[18px] font-semibold text-danger"
                >
                  {p.message}
                </p>
              ))}
              <div className="flex items-center justify-between">
                <QuantityStepper
                  value={line.quantity}
                  max={MAX_LINE_QUANTITY}
                  label={line.name}
                  onChange={(value) => store().setQuantity(line.lineId, value)}
                />
                <IconButton
                  label={`Remove ${line.name}`}
                  onClick={() => store().removeLine(line.lineId)}
                >
                  <Trash2 size={20} strokeWidth={1.75} aria-hidden className="text-danger" />
                </IconButton>
              </div>
            </li>
          );
        })}
      </ul>

      <Totals quote={quote} isChecking={isChecking} delivery={cart.fulfilment === "DELIVERY"} />

      {signedInKnown && !signedIn ? (
        <FormAlert tone="info">
          Sign in to see your total and check out. Your order stays here.
        </FormAlert>
      ) : null}
      {error instanceof ApiError && !(error.status === 401) ? (
        <FormAlert>
          {error.message}{" "}
          <button
            type="button"
            onClick={() => void refetch()}
            className="font-semibold underline underline-offset-4"
          >
            Try again
          </button>
        </FormAlert>
      ) : null}
      {quote?.problems
        .filter((problem) => problem.code === "EXTRA_UNAVAILABLE")
        .map((problem, index) => {
          const line = cart.lines.find(
            (item) =>
              item.mealId === problem.mealId &&
              (!problem.extraId || item.extras.some((extra) => extra.extraId === problem.extraId)),
          );
          if (!line) return null;
          const extra = line.extras.find((item) => item.extraId === problem.extraId);
          const href = extra
            ? (`${mealHref(line.mealId)}?chooseExtra=${encodeURIComponent(extra.extraId)}` as Route)
            : mealHref(line.mealId);
          return (
            <FormAlert key={`${problem.code}-${problem.extraId}-${index}`} tone="info">
              {problem.message}{" "}
              <Link
                href={href}
                onClick={onNavigate}
                className="font-semibold underline underline-offset-4"
              >
                Choose an available price for {line.name}
              </Link>
            </FormAlert>
          );
        })}

      <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t border-line bg-surface/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-sm md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        {signedInKnown && !signedIn ? (
          <Button asChild size="lg" fullWidth onClick={onNavigate}>
            <Link href={"/login?next=%2Fcart" as Route}>Sign in to continue</Link>
          </Button>
        ) : (
          <Button asChild size="lg" fullWidth aria-disabled={blocked} onClick={onNavigate}>
            <Link
              href={"/checkout" as Route}
              aria-disabled={blocked}
              tabIndex={blocked ? -1 : undefined}
              onClick={(e) => blocked && e.preventDefault()}
            >
              Continue to checkout
            </Link>
          </Button>
        )}
        <Button variant="ghost" fullWidth onClick={() => store().clear()}>
          <ShoppingBag size={18} strokeWidth={1.75} aria-hidden />
          Clear order
        </Button>
      </div>
    </div>
  );
}

function Totals({
  quote,
  isChecking,
  delivery,
}: {
  quote: QuoteDto | undefined;
  isChecking: boolean;
  delivery: boolean;
}) {
  if (!quote) {
    return (
      <p
        role="status"
        className="rounded-lg bg-navy-50 px-3 py-3 text-[15px] leading-[22px] font-semibold text-navy"
      >
        {isChecking
          ? "Checking meal availability…"
          : "Your total appears here once the meals are checked."}
      </p>
    );
  }
  return (
    <dl
      aria-busy={isChecking || undefined}
      className="flex flex-col gap-1.5 rounded-lg bg-navy-50 px-3 py-3"
    >
      <div className="flex justify-between text-[15px]">
        <dt className="text-ink-muted">Food</dt>
        <dd className="tabular-nums">{formatGhs(quote.itemsSubtotalGhs)}</dd>
      </div>
      {delivery ? (
        <div className="flex justify-between text-[15px]">
          <dt className="text-ink-muted">
            Delivery{quote.deliveryZone ? ` · ${quote.deliveryZone.name}` : ""}
          </dt>
          <dd className="tabular-nums">{formatGhs(quote.deliveryFeeGhs)}</dd>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between">
        <dt className="text-[15px] font-semibold text-navy">Total</dt>
        <dd>
          <Price value={quote.totalGhs} size="detail" />
        </dd>
      </div>
      {isChecking ? (
        <p className="text-[13px] font-medium text-ink-muted">Checking meal availability…</p>
      ) : null}
    </dl>
  );
}
