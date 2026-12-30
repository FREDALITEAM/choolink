import Link from "next/link";
import Image from "next/image";
import { Bike, MapPin, Store } from "lucide-react";
import { FavouriteButton } from "@/features/favourites/FavouriteButton";
import { Badge } from "@/components/ui/Badge";
import { DealPrice } from "@/components/shared/DealPrice";
import { Skeleton } from "@/components/ui/Skeleton";
import type { CardDto, CardLabel } from "@/lib/api/types/marketplace";
import { mealHref, vendorHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { FoodImage } from "./FoodImage";
import { LinkPendingVeil } from "./LinkPendingVeil";
import { RatingSummary } from "./ReviewRating";
import { StockLeft } from "./StockLeft";

type Props = {
  meal: CardDto;
  priority?: boolean;
  className?: string;
};

const LABELS: Record<CardLabel, { text: string; tone: "gold" | "neutral" }> = {
  PICKED_BY_CHOOLINK: { text: "Picked by ChooLink", tone: "gold" },
  SPONSORED: { text: "Sponsored", tone: "neutral" },
  TRENDING: { text: "Trending", tone: "neutral" },
  POPULAR: { text: "Popular", tone: "neutral" },
  NEW: { text: "New", tone: "neutral" },
};

/**
 * A meal in a grid or row: photo, name, the kitchen (logo, name, area), price, how it can be had, and a responsive
 * card-aware "Order" CTA (with 3 indicator dots beneath when extras are available). Server-rendered.
 */
export function FoodCard({ meal, priority, className }: Props) {
  const label = meal.label ? LABELS[meal.label] : null;
  const unavailable = !meal.available;
  const dimImage = meal.soldOut || (unavailable && meal.storeOpen);
  const status = meal.soldOut
    ? "Sold out"
    : !meal.storeOpen
      ? "Closed now"
      : unavailable
        ? "Unavailable"
        : null;
  const ways = [meal.pickupEnabled && "Pickup", meal.deliveryEnabled && "Delivery"]
    .filter(Boolean)
    .join(" and ");

  return (
    <article
      className={cn(
        "no-callout group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-[transform,box-shadow,border-color] duration-200 ease-out",
        "focus-within:border-navy/30 hover:-translate-y-0.5 hover:border-navy/20 hover:shadow-raised active:translate-y-0 active:scale-[0.98] active:shadow-card motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
        className,
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-navy-50">
        <FoodImage
          src={meal.imageUrl}
          alt={`${meal.name} from ${meal.vendor.name}, ${meal.vendor.area}`}
          sizes="(min-width: 1280px) 280px, (min-width: 768px) 30vw, 50vw"
          priority={priority}
          className={cn(
            "transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:group-hover:scale-100",
            dimImage && "opacity-50 grayscale",
          )}
        />
        {label ? (
          <Badge tone={label.tone} className="absolute top-2.5 left-2.5 normal-case shadow-card">
            {label.text}
          </Badge>
        ) : null}
        {meal.categoryName && !status ? (
          <span className="absolute bottom-2.5 left-2.5 max-w-[calc(100%-1.25rem)] truncate rounded-full bg-surface/90 px-2.5 py-0.5 text-[11px] leading-4 font-semibold text-navy shadow-card backdrop-blur-sm">
            {meal.categoryName}
          </span>
        ) : null}
        {status ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <span
              className={cn(
                "rounded-full px-3 py-1 text-[12px] leading-4 font-bold tracking-wide uppercase shadow-raised",
                meal.soldOut ? "bg-danger text-white" : "bg-brand-navy text-white",
              )}
            >
              {status}
            </span>
          </span>
        ) : null}
        <FavouriteButton kind="meal" id={meal.id} className="absolute top-2 right-2" />
      </div>

      <div className="@container flex flex-1 flex-col gap-2 p-2.5 sm:p-3.5">
        <h3 className="line-clamp-2 text-[15px] leading-5 font-bold text-navy sm:text-[16px] sm:leading-[22px]">
          <Link
            href={mealHref(meal.id)}
            className="after:absolute after:inset-0 after:z-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-gold"
          >
            {meal.name}
            <LinkPendingVeil className="rounded-2xl" />
          </Link>
        </h3>

        <Link
          href={vendorHref(meal.vendor.slug)}
          className="relative z-10 flex w-fit max-w-full min-w-0 items-center gap-2 rounded-md text-[13px] leading-[18px] focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none hover:[&_.kitchen]:text-navy hover:[&_.kitchen]:underline"
        >
          <span className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-navy-50 text-navy ring-1 ring-line">
            {meal.vendor.logoUrl ? (
              <Image
                src={meal.vendor.logoUrl}
                alt=""
                fill
                unoptimized
                sizes="24px"
                className="object-cover"
              />
            ) : (
              <Store size={13} strokeWidth={1.75} aria-hidden />
            )}
          </span>
          <span className="min-w-0">
            <span className="kitchen block truncate font-semibold text-ink">
              {meal.vendor.name}
            </span>
            <span className="flex items-center gap-0.5 truncate text-[12px] leading-4 text-ink-muted">
              <MapPin size={11} strokeWidth={2} aria-hidden className="shrink-0" />
              <span className="truncate">{meal.vendor.area}</span>
            </span>
            <RatingSummary rating={meal.vendor.rating} className="mt-0.5" />
          </span>
        </Link>

        <div className="mt-auto flex flex-col gap-1.5 border-t border-line/70 pt-2.5">
          <div className="flex flex-wrap items-start justify-between gap-x-1.5 gap-y-1.5">
            <div className="flex min-h-7 min-w-0 max-w-full items-center @[165px]:min-h-8 @[205px]:min-h-9">
              <DealPrice
                priceGhs={meal.priceGhs}
                regularPriceGhs={meal.regularPriceGhs}
                deal={meal.deal}
                size="feature"
              />
            </div>

            <div aria-hidden className="ml-auto flex shrink-0 flex-col items-center gap-1">
              <span
                className={cn(
                  "inline-flex h-7 items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-bold whitespace-nowrap shadow-card transition-colors @[165px]:h-8 @[165px]:px-3 @[165px]:text-[12px] @[205px]:h-9 @[205px]:px-3.5",
                  meal.available
                    ? "bg-gold text-brand-navy-deep group-hover:bg-gold-600"
                    : "bg-navy-50 text-ink-muted",
                )}
              >
                {meal.available ? "Order" : "View"}
              </span>
              {meal.hasExtras ? (
                <span className="flex items-center gap-1" title="Extras available">
                  <span className="size-1 rounded-full bg-gold-600 @[165px]:size-1.5" />
                  <span className="size-1 rounded-full bg-gold-600/80 @[165px]:size-1.5" />
                  <span className="size-1 rounded-full bg-gold-600/60 @[165px]:size-1.5" />
                </span>
              ) : null}
            </div>
          </div>

          {meal.hasExtras ? <span className="sr-only">Extras available</span> : null}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4 font-semibold text-ink-muted empty:hidden">
            <StockLeft value={meal.stockLeft} />
            {ways ? (
              <span className="flex items-center gap-1.5" title={`${ways} available`}>
                {meal.pickupEnabled ? <Store size={13} strokeWidth={1.75} aria-hidden /> : null}
                {meal.deliveryEnabled ? <Bike size={14} strokeWidth={1.75} aria-hidden /> : null}
                <span className="sr-only sm:not-sr-only">
                  {[meal.pickupEnabled && "Pickup", meal.deliveryEnabled && "Delivery"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

export function FoodCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-line bg-surface",
        className,
      )}
    >
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="flex flex-col gap-2 p-2.5 sm:p-3.5">
        <Skeleton className="h-5 w-4/5" />
        <div className="flex items-center gap-2">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="flex flex-col gap-1.5 border-t border-line/70 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-7 w-14 rounded-full sm:h-8 sm:w-16" />
          </div>
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </div>
    </div>
  );
}
