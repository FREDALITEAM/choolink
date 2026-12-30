"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Bike,
  Check,
  ChevronRight,
  Clock,
  HandCoins,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Users,
} from "lucide-react";
import { DealPrice } from "@/components/shared/DealPrice";
import { ShareButton } from "@/components/shared/ShareButton";
import { FavouriteButton } from "@/features/favourites/FavouriteButton";
import { Button } from "@/components/ui/Button";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { OWN_STORE_MESSAGE, useAddToCart, useIsOwnStore } from "@/features/cart/hooks";
import { MAX_LINE_QUANTITY, useBuyNowStore, type CartExtra } from "@/features/cart/store";
import type { PaymentMode } from "@/lib/api/types/order";
import { useSetting } from "@/lib/config/ConfigProvider";
import { RatingSummary } from "@/components/shared/ReviewRating";
import type { ExtraDto, MealDetailDto } from "@/lib/api/types/marketplace";
import { addGhs, formatGhs, mulGhs } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { vendorHref } from "@/lib/routes";
import { flyToCart } from "@/lib/pwa/cartFlight";
import { haptic } from "@/lib/pwa/environment";
import { startNavigationProgress } from "@/components/shared/NavigationProgress";
import { PhotoCarousel } from "./PhotoCarousel";
import { closedReason } from "./storeState";

type Props = {
  meal: MealDetailDto;
  /** Called after the meal was added, for example to close the sheet. */
  onAdded?: () => void;
  /** Set on the full page, where the photo is the page's main image. */
  priorityImage?: boolean;
  /** False inside the sheet, whose title already says the meal name. */
  showName?: boolean;
};

const MAX_EXTRA_QUANTITY = 10;

/** Long descriptions are cut to a few lines with "Read more"; short ones show in full. */
const LONG_DESCRIPTION = 180;

/** Clean, calm editorial description right below the vendor row without heavy boxes. */
function AboutMeal({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_DESCRIPTION || text.split("\n").length > 3;
  return (
    <section aria-label="Meal description" className="border-t border-line/70 pt-3">
      <p
        id="about-meal-text"
        className={cn(
          "text-[14px] leading-[21px] whitespace-pre-line text-ink-muted",
          long && !open && "line-clamp-3",
        )}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="about-meal-text"
          className="mt-1 inline-flex h-7 items-center text-[13px] font-bold text-navy underline decoration-gold decoration-2 underline-offset-4 hover:decoration-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          {open ? "Show less" : "Read more"}
        </button>
      ) : null}
    </section>
  );
}

/** A small round − / + pair used inside an extra card (the meal's own quantity uses the full QuantityStepper). */
function MiniStepper({
  value,
  max,
  name,
  disabled = false,
  onChange,
}: {
  value: number;
  max: number;
  name: string;
  disabled?: boolean;
  onChange: (q: number) => void;
}) {
  const button =
    "grid size-9 place-items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-40";
  return (
    <div role="group" aria-label={`How many ${name}`} className="flex items-center gap-1">
      <button
        type="button"
        className={cn(button, "bg-surface text-navy ring-1 ring-line hover:bg-navy-50")}
        disabled={disabled}
        aria-label={value === 1 ? `Remove ${name}` : `One less ${name}`}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={16} strokeWidth={2.25} aria-hidden />
      </button>
      <span
        aria-live="polite"
        className="w-6 text-center text-[15px] font-bold text-navy tabular-nums"
      >
        {value}
      </span>
      <button
        type="button"
        className={cn(button, "bg-brand-navy text-white hover:bg-brand-navy-mid")}
        aria-label={`One more ${name}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={16} strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  );
}

/**
 * One extra as a tappable card. Single extras toggle with a check; extras that can be taken several times start with
 * "Add" and become a − n + counter. Unavailable ones stay visible (so people know they exist) but cannot be chosen.
 */
function ExtraOption({
  extra,
  values,
  selectedTotal,
  disabled,
  highlighted,
  onChange,
}: {
  extra: ExtraDto;
  values: Record<string, number>;
  selectedTotal: number;
  disabled: boolean;
  highlighted: boolean;
  onChange: (optionId: string, q: number) => void;
}) {
  const itemRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) itemRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);
  const max = Math.min(extra.maxQuantity, MAX_EXTRA_QUANTITY);
  const optionValue = (optionId: string) => values[`${extra.id}:${optionId}`] ?? 0;
  const focusRing = highlighted ? "ring-2 ring-gold ring-offset-2" : "";
  const shell = cn(
    "flex min-h-16 w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors",
  );

  if (!extra.isAvailable || extra.options.every((option) => !option.isAvailable)) {
    return (
      <li ref={itemRef} className={cn(shell, "border-dashed bg-canvas", focusRing)}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] leading-5 font-semibold text-ink-muted">
            {extra.name}
          </span>
          <span className="text-[12px] leading-4 font-medium text-ink-muted">Sold out</span>
        </span>
      </li>
    );
  }

  const options = extra.options;
  const total = options.reduce((sum, option) => sum + optionValue(option.id), 0);
  const atMax = total >= max;
  const label = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[15px] leading-5 font-semibold text-navy">{extra.name}</span>
      <span className="text-[13px] leading-[18px] font-semibold text-ink-muted tabular-nums">
        {extra.hasPriceOptions ? "from " : "+"}
        {formatGhs(extra.priceGhs)}
        {max > 1 ? <span className="font-medium"> each · up to {max}</span> : null}
      </span>
    </span>
  );

  if (options.length > 1) {
    return (
      <li
        ref={itemRef}
        className={cn("overflow-hidden rounded-xl border border-line bg-surface", focusRing)}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line/80 bg-navy-50/70 px-3.5 py-2.5">
          <span className="min-w-0 flex-1">{label}</span>
          <span className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-1 text-[12px] font-bold text-navy tabular-nums">
            {total}/{max}
          </span>
        </div>
        <ul className="flex flex-col divide-y divide-line/80">
          {options.map((option) => {
            const value = optionValue(option.id);
            const optionUnavailable = !option.isAvailable;
            const quantityMax = max - total + value;
            return (
              <li
                key={option.id}
                className={cn(
                  "flex min-h-14 items-center gap-2 py-2.5 pl-5 pr-3",
                  value > 0 && "bg-navy-50/80",
                  optionUnavailable && "bg-canvas/70",
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={cn(
                      "text-[14px] leading-5 font-medium",
                      value > 0 && "font-bold",
                      optionUnavailable ? "text-ink-muted" : "text-navy",
                    )}
                  >
                    {option.label}
                  </span>
                  <span className="text-[12px] leading-4 text-ink-muted tabular-nums">
                    +{formatGhs(option.priceGhs)}
                    {optionUnavailable ? " · Sold out" : ""}
                  </span>
                </span>
                {value > 0 ? (
                  <MiniStepper
                    value={value}
                    max={quantityMax}
                    name={`${extra.name} (${option.label})`}
                    disabled={disabled}
                    onChange={(quantity) => onChange(option.id, quantity)}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={disabled || optionUnavailable || atMax}
                    onClick={() => onChange(option.id, 1)}
                    aria-label={`Add ${extra.name} (${option.label})`}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-surface px-3 text-[13px] font-bold text-navy ring-1 ring-line transition-colors hover:bg-brand-navy hover:text-white focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-50"
                  >
                    <Plus size={15} strokeWidth={2.25} aria-hidden />
                    Add
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {atMax ? (
          <p className="border-t border-line bg-canvas px-3.5 py-2 text-[12px] font-semibold text-ink-muted">
            At most {max} of {extra.name}
          </p>
        ) : null}
      </li>
    );
  }

  const option = options[0];
  if (!option) return null;
  const value = optionValue(option.id);
  const selected = value > 0;
  const optionUnavailable = !option.isAvailable;
  const optionLabel = option.label ? ` (${option.label})` : "";
  const labelWithPrice = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[15px] leading-5 font-semibold text-navy">{extra.name}</span>
      <span className="text-[13px] leading-[18px] font-semibold text-ink-muted tabular-nums">
        +{formatGhs(option.priceGhs)}
        {max > 1 ? <span className="font-medium"> each · up to {max}</span> : null}
        {optionUnavailable ? <span className="font-medium"> · Sold out</span> : null}
      </span>
    </span>
  );
  if (optionUnavailable) {
    return (
      <li ref={itemRef} className={cn(shell, "border-dashed bg-canvas", focusRing)}>
        {labelWithPrice}
      </li>
    );
  }

  if (max <= 1) {
    return (
      <li ref={itemRef} className={focusRing}>
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          disabled={disabled}
          onClick={() => onChange(option.id, selected ? 0 : 1)}
          className={cn(
            shell,
            selected ? "border-navy bg-navy-50" : "border-line bg-surface",
            "focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-60",
            !selected && "hover:border-navy/40",
            focusRing,
          )}
        >
          {labelWithPrice}
          <span
            aria-hidden
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-full border-2 transition-colors",
              selected
                ? "border-brand-navy bg-brand-navy text-white dark:border-gold dark:bg-gold dark:text-brand-navy-deep"
                : "border-line bg-surface",
            )}
          >
            {selected ? <Check size={15} strokeWidth={3} /> : null}
          </span>
        </button>
      </li>
    );
  }

  return (
    <li
      ref={itemRef}
      className={cn(shell, selected ? "border-navy bg-navy-50" : "border-line bg-white", focusRing)}
    >
      {labelWithPrice}
      {selected ? (
        <MiniStepper
          value={value}
          max={max}
          name={`${extra.name}${optionLabel}`}
          disabled={disabled}
          onChange={(quantity) => onChange(option.id, quantity)}
        />
      ) : (
        <button
          type="button"
          onClick={() => onChange(option.id, 1)}
          aria-label={`Add ${extra.name}${optionLabel}`}
          disabled={disabled || selectedTotal >= max}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-surface px-3.5 text-[13px] font-bold text-navy ring-1 ring-line transition-colors hover:bg-brand-navy hover:text-white focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:opacity-60"
        >
          <Plus size={15} strokeWidth={2.25} aria-hidden />
          Add
        </button>
      )}
    </li>
  );
}

/** One meal: photos, details, extras, quantity and a live line total (display only; the order is priced by the server). */
export function MealDetail({ meal, onAdded, priorityImage, showName = true }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightedExtraId = searchParams.get("chooseExtra");
  const communityEnabled = useSetting("community.enabled", true);
  const reviewsEnabled = useSetting("reviews.enabled", false);
  const addToCart = useAddToCart();
  const now = useNowMinute();
  const [quantity, setQuantity] = useState(1);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [shareOpen, setShareOpen] = useState(false);
  const addBtnRef = useRef<HTMLButtonElement>(null);

  const ownStore = useIsOwnStore(meal.vendor.id);
  const reason = !meal.isAvailable
    ? "Sold out"
    : closedReason(meal.vendor.availability, meal.vendor.hours, now);
  const blocked = ownStore || !meal.available || reason !== null;

  const selected: CartExtra[] = meal.extras.flatMap((extra) =>
    extra.isAvailable
      ? extra.options.flatMap((option) => {
          const optionQuantity = chosen[`${extra.id}:${option.id}`] ?? 0;
          if (!option.isAvailable || optionQuantity <= 0) return [];
          const displayName = option.label ? `${extra.name} (${option.label})` : extra.name;
          return [
            {
              extraId: extra.id,
              optionId: option.id,
              name: extra.name,
              displayName,
              priceGhs: option.priceGhs,
              quantity: optionQuantity,
            },
          ];
        })
      : [],
  );
  const extrasEach = addGhs("0.00", ...selected.map((e) => mulGhs(e.priceGhs, e.quantity)));
  const unit = addGhs(meal.priceGhs, extrasEach);
  const extrasCount = selected.reduce((n, e) => n + e.quantity, 0);
  const prep = meal.prepMinutes ?? meal.vendor.avgPrepMinutes;
  const total = mulGhs(unit, quantity);

  const vendor = {
    id: meal.vendor.id,
    name: meal.vendor.name,
    slug: meal.vendor.slug,
    pickupEnabled: meal.vendor.pickupEnabled,
    deliveryEnabled: meal.vendor.deliveryEnabled,
  };
  const line = {
    mealId: meal.id,
    name: meal.name,
    imageUrl: meal.images[0]?.cardUrl ?? meal.images[0]?.url ?? null,
    unitPriceGhs: meal.priceGhs,
    quantity,
    extras: selected,
  };

  function add() {
    if (addToCart(vendor, line) === "added") {
      haptic("medium");
      flyToCart(addBtnRef.current, line.imageUrl);
      if (onAdded) {
        window.setTimeout(onAdded, 240);
      }
    }
  }

  /** Buys this meal straight away: checkout for just this item, the cart untouched. */
  function buy(mode: PaymentMode) {
    useBuyNowStore.getState().startWith(vendor, line);
    startNavigationProgress();
    router.push(`/checkout?buy=now&mode=${mode}` as Route);
  }

  return (
    <div className="flex flex-col gap-5">
      <PhotoCarousel images={meal.images} name={meal.name} priority={priorityImage} />

      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          {showName ? (
            <h1 className="min-w-0 text-[24px] leading-[30px] font-extrabold tracking-[-0.01em] text-navy">
              {meal.name}
            </h1>
          ) : <span />}
          <div className="flex shrink-0 items-start gap-2">
            <ShareButton kind="meal" id={meal.id} onExpandedChange={setShareOpen} />
            {!shareOpen ? <FavouriteButton kind="meal" id={meal.id} /> : null}
          </div>
        </div>
        <div className="flex items-start justify-between gap-3">
          <Link
            href={vendorHref(meal.vendor.slug)}
            className="group flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-navy-50 text-navy ring-1 ring-line">
              {meal.vendor.logoUrl ? (
                <Image
                  src={meal.vendor.logoUrl}
                  alt=""
                  fill
                  unoptimized
                  sizes="40px"
                  className="object-cover"
                />
              ) : (
                <Store size={18} strokeWidth={1.75} aria-hidden />
              )}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="flex items-center gap-0.5 truncate text-[15px] leading-5 font-bold text-navy group-hover:underline">
                {meal.vendor.name}
                <ChevronRight
                  size={16}
                  strokeWidth={2}
                  aria-hidden
                  className="shrink-0 text-ink-muted"
                />
              </span>
              <span className="truncate text-[13px] leading-[18px] text-ink-muted">
                {meal.vendor.location.area}, {meal.vendor.location.town}
              </span>
              {reviewsEnabled ? <RatingSummary rating={meal.vendor.rating} /> : null}
            </span>
          </Link>
          <DealPrice
            priceGhs={meal.priceGhs}
            regularPriceGhs={meal.regularPriceGhs}
            deal={meal.deal}
            size="feature"
            className="shrink-0 pt-1 [&>span:last-child]:text-[22px]"
          />
        </div>

        {meal.description ? <AboutMeal text={meal.description} /> : null}

        <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold" aria-label="Ordering details">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1",
              reason
                ? meal.isAvailable
                  ? "bg-navy-100 text-navy"
                  : "bg-danger-50 text-danger"
                : "bg-success-50 text-success",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                reason ? (meal.isAvailable ? "bg-navy" : "bg-danger") : "bg-success",
              )}
            />
            {reason ?? "Open now"}
          </span>
          {prep ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2.5 py-1 text-ink-muted">
              <Clock size={13} strokeWidth={1.85} aria-hidden className="text-navy" />
              About {prep} min
            </span>
          ) : null}
          {meal.vendor.pickupEnabled || meal.vendor.deliveryEnabled ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-2.5 py-1 text-ink-muted">
              {meal.vendor.pickupEnabled ? (
                <Store size={13} strokeWidth={1.85} aria-hidden className="text-navy" />
              ) : null}
              {meal.vendor.deliveryEnabled ? (
                <Bike size={13} strokeWidth={1.85} aria-hidden className="text-navy" />
              ) : null}
              {[meal.vendor.pickupEnabled && "Pickup", meal.vendor.deliveryEnabled && "Delivery"]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </div>
      </div>

      {meal.extras.length > 0 ? (
        <section aria-labelledby="extras-heading" className="flex flex-col gap-3 border-t border-line/70 pt-4">
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2
                id="extras-heading"
                className="text-[18px] leading-6 font-bold text-navy"
              >
                Add extras
              </h2>
              <p className="text-[13px] leading-[18px] text-ink-muted">
                Optional sides, toppings, or drinks to go with your meal.
              </p>
            </div>
            {extrasCount > 0 ? (
              <span
                aria-live="polite"
                className="shrink-0 rounded-full bg-gold-100 px-2.5 py-1 text-[12px] leading-4 font-bold text-navy tabular-nums"
              >
                {extrasCount} added · +{formatGhs(extrasEach)}
              </span>
            ) : null}
          </div>
          <ul className="flex flex-col gap-2">
            {meal.extras.map((extra) => (
              <ExtraOption
                key={extra.id}
                extra={extra}
                values={chosen}
                selectedTotal={extra.options.reduce(
                  (sum, option) => sum + (chosen[`${extra.id}:${option.id}`] ?? 0),
                  0,
                )}
                disabled={blocked}
                highlighted={extra.id === highlightedExtraId}
                onChange={(optionId, q) => {
                  const key = `${extra.id}:${optionId}`;
                  const selectedTotal = extra.options.reduce(
                    (sum, option) => sum + (chosen[`${extra.id}:${option.id}`] ?? 0),
                    0,
                  );
                  const old = chosen[key] ?? 0;
                  const totalLimit = Math.min(extra.maxQuantity, MAX_EXTRA_QUANTITY);
                  const next = Math.max(0, Math.min(q, totalLimit - (selectedTotal - old)));
                  setChosen((current) => ({ ...current, [key]: next }));
                }}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-2.5 pt-3 pb-3",
          showName
            ? "border-t border-line"
            : "sticky bottom-0 -mx-5 border-t border-line bg-surface/95 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(16,45,89,0.08)] backdrop-blur-sm",
        )}
      >
        {extrasCount > 0 ? (
          <p className="flex justify-between text-[12px] leading-4 font-medium text-ink-muted tabular-nums">
            <span>
              Meal {formatGhs(meal.priceGhs)} + extras {formatGhs(extrasEach)}
            </span>
            <span>{formatGhs(unit)} each</span>
          </p>
        ) : null}
        <div className="flex items-center gap-2.5">
          <QuantityStepper
            value={quantity}
            min={1}
            max={MAX_LINE_QUANTITY}
            onChange={setQuantity}
            label={meal.name}
            disabled={blocked}
          />
          <Button
            size="lg"
            className="min-w-0 flex-1"
            disabled={blocked}
            onClick={() => buy("SELF")}
          >
            <span className="truncate">
              {ownStore
                ? "I'll pay"
                : blocked
                  ? (reason ?? "Not available")
                  : `I'll pay · ${formatGhs(total)}`}
            </span>
          </Button>
        </div>
        <div className={cn("grid gap-2", communityEnabled ? "grid-cols-3" : "grid-cols-2")}>
          {/* for collecting several meals first; the buttons around it buy this one now */}
          <Button
            ref={addBtnRef}
            variant="outline"
            size="sm"
            disabled={blocked}
            onClick={add}
            aria-label={`Add to cart · ${formatGhs(total)}`}
            className="h-11 gap-1.5 px-2 text-[13px]"
          >
            <ShoppingBag size={17} strokeWidth={1.75} aria-hidden />
            Add to cart
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={blocked}
            onClick={() => buy("PAY_FOR_ME")}
            className="h-11 gap-1.5 px-2 text-[13px]"
          >
            <HandCoins size={17} strokeWidth={1.75} aria-hidden />
            Pay for Me
          </Button>
          {communityEnabled ? (
            <Button
              variant="outline"
              size="sm"
              disabled={blocked}
              onClick={() => buy("COMMUNITY")}
              aria-label="Ask the community"
              className="h-11 gap-1.5 px-2 text-[13px]"
            >
              <Users size={17} strokeWidth={1.75} aria-hidden />
              Community
            </Button>
          ) : null}
        </div>
        {ownStore ? (
          <p className="text-center text-[13px] leading-[18px] font-medium text-ink-muted">
            {OWN_STORE_MESSAGE}
          </p>
        ) : null}
      </div>
    </div>
  );
}
