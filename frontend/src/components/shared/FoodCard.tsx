import Link from "next/link";
import { QuickAddButton } from "@/components/customer/QuickAddButton";
import { Badge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import type { CardDto, CardLabel } from "@/lib/api/types/marketplace";
import { mealHref, vendorHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { FoodImage } from "./FoodImage";
import { Price } from "./Price";

type Props = {
  meal: CardDto;
  /**
   * Offer the "+" for meals with no required choices: true adds to the cart; a function replaces that (the UI gallery).
   * Leave it out where quick add makes no sense.
   */
  quickAdd?: boolean | ((meal: CardDto) => void);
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

export function FoodCard({ meal, quickAdd, priority, className }: Props) {
  const label = meal.label ? LABELS[meal.label] : null;
  const canQuickAdd = Boolean(quickAdd) && meal.available && !meal.hasExtras;
  const unavailable = !meal.available;

  return (
    <article className={cn("group relative flex flex-col gap-2", className)}>
      <div className="relative aspect-square overflow-hidden rounded-xl bg-navy-50">
        <FoodImage
          src={meal.imageUrl}
          alt={`${meal.name} from ${meal.vendor.name}, ${meal.vendor.area}`}
          sizes="(min-width: 1280px) 240px, (min-width: 768px) 25vw, 50vw"
          priority={priority}
          className={cn("transition-opacity", unavailable && "opacity-40 grayscale")}
        />
        {label ? (
          <Badge tone={label.tone} className="absolute top-2 left-2 normal-case">
            {label.text}
          </Badge>
        ) : null}
        {meal.soldOut ? (
          <Badge tone="danger" className="absolute bottom-2 left-2">
            Sold out
          </Badge>
        ) : !meal.storeOpen ? (
          <Badge tone="neutral" className="absolute bottom-2 left-2">
            Closed
          </Badge>
        ) : null}
        {canQuickAdd ? (
          <QuickAddButton
            meal={meal}
            onAdd={typeof quickAdd === "function" ? quickAdd : undefined}
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5 px-0.5">
        <h3 className="line-clamp-2 text-[15px] leading-5 font-semibold text-ink">
          <Link
            href={mealHref(meal.id)}
            className="rounded-sm after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-gold"
          >
            {meal.name}
          </Link>
        </h3>
        <Link
          href={vendorHref(meal.vendor.slug)}
          className="relative z-10 line-clamp-1 w-fit max-w-full rounded-sm py-0.5 text-[13px] leading-[18px] font-medium text-ink-muted hover:text-navy hover:underline"
        >
          {meal.vendor.name}
        </Link>
        <Price value={meal.priceGhs} size="card" />
      </div>
    </article>
  );
}

export function FoodCardSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("flex flex-col gap-2", className)}>
      <Skeleton className="aspect-square rounded-xl" />
      <Skeleton className="h-5 w-4/5" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-5 w-1/3" />
    </div>
  );
}
