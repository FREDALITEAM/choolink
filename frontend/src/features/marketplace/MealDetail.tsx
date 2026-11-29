"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bike, Clock, HandCoins, Plus, ShoppingBag, Store, Users } from "lucide-react";
import { Price } from "@/components/shared/Price";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { OWN_STORE_MESSAGE, useAddToCart, useIsOwnStore } from "@/features/cart/hooks";
import { MAX_LINE_QUANTITY, useBuyNowStore, type CartExtra } from "@/features/cart/store";
import type { PaymentMode } from "@/lib/api/types/order";
import { useSetting } from "@/lib/config/ConfigProvider";
import type { ExtraDto, MealDetailDto } from "@/lib/api/types/marketplace";
import { addGhs, formatGhs, mulGhs } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { vendorHref } from "@/lib/routes";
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

function ExtraRow({
  extra,
  value,
  onChange,
}: {
  extra: ExtraDto;
  value: number;
  onChange: (q: number) => void;
}) {
  const max = Math.min(extra.maxQuantity, MAX_EXTRA_QUANTITY);
  const price = `+${formatGhs(extra.priceGhs)}`;

  if (!extra.isAvailable) {
    return (
      <li className="flex min-h-11 items-center justify-between gap-3 py-1 text-ink-muted">
        <span className="text-[15px]">{extra.name}</span>
        <Badge tone="neutral">Unavailable</Badge>
      </li>
    );
  }
  if (max <= 1) {
    return (
      <li>
        <Checkbox
          checked={value > 0}
          onCheckedChange={(checked) => onChange(checked ? 1 : 0)}
          description={price}
        >
          {extra.name}
        </Checkbox>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-3 py-1">
      <span className="flex flex-col">
        <span className="text-[15px] leading-[22px] text-ink">{extra.name}</span>
        <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
          {price} each · up to {max}
        </span>
      </span>
      <QuantityStepper value={value} min={0} max={max} onChange={onChange} label={extra.name} />
    </li>
  );
}

/** One meal: photos, details, extras, quantity and a live line total (display only; the order is priced by the server). */
export function MealDetail({ meal, onAdded, priorityImage, showName = true }: Props) {
  const router = useRouter();
  const communityEnabled = useSetting("community.enabled", true);
  const addToCart = useAddToCart();
  const now = useNowMinute();
  const [quantity, setQuantity] = useState(1);
  const [chosen, setChosen] = useState<Record<string, number>>({});

  const ownStore = useIsOwnStore(meal.vendor.id);
  const reason = !meal.isAvailable
    ? "Sold out"
    : closedReason(meal.vendor.availability, meal.vendor.hours, now);
  const blocked = ownStore || !meal.available || reason !== null;

  const selected: CartExtra[] = meal.extras
    .filter((e) => e.isAvailable && (chosen[e.id] ?? 0) > 0)
    .map((e) => ({ extraId: e.id, name: e.name, priceGhs: e.priceGhs, quantity: chosen[e.id] }));
  const unit = addGhs(meal.priceGhs, ...selected.map((e) => mulGhs(e.priceGhs, e.quantity)));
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
    if (addToCart(vendor, line) === "added") onAdded?.();
  }

  /** Buys this meal straight away: checkout for just this item, the cart untouched. */
  function buy(mode: PaymentMode) {
    useBuyNowStore.getState().startWith(vendor, line);
    router.push(`/checkout?buy=now&mode=${mode}` as Route);
  }

  return (
    <div className="flex flex-col gap-4">
      <PhotoCarousel images={meal.images} name={meal.name} priority={priorityImage} />

      <div className="flex flex-col gap-1">
        {showName ? (
          <h1 className="text-[22px] leading-7 font-bold text-navy">{meal.name}</h1>
        ) : null}
        <p className="text-[15px] leading-[22px]">
          <Link
            href={vendorHref(meal.vendor.slug)}
            className="font-semibold text-navy hover:underline"
          >
            {meal.vendor.name}
          </Link>
          <span className="text-ink-muted">
            {" "}
            · {meal.vendor.location.area}, {meal.vendor.location.town}
          </span>
        </p>
        <Price value={meal.priceGhs} size="detail" className="mt-1" />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-[18px] font-medium text-ink-muted">
        {reason ? (
          <Badge tone={meal.isAvailable ? "neutral" : "danger"}>{reason}</Badge>
        ) : (
          <Badge tone="success">Open now</Badge>
        )}
        {(meal.prepMinutes ?? meal.vendor.avgPrepMinutes) ? (
          <span className="inline-flex items-center gap-1">
            <Clock size={16} strokeWidth={1.75} aria-hidden />
            About {meal.prepMinutes ?? meal.vendor.avgPrepMinutes} min
          </span>
        ) : null}
        {meal.vendor.pickupEnabled ? (
          <span className="inline-flex items-center gap-1">
            <Store size={16} strokeWidth={1.75} aria-hidden />
            Pickup
          </span>
        ) : null}
        {meal.vendor.deliveryEnabled ? (
          <span className="inline-flex items-center gap-1">
            <Bike size={16} strokeWidth={1.75} aria-hidden />
            Delivery
          </span>
        ) : null}
      </div>

      {meal.description ? (
        <p className="text-[15px] leading-[22px] text-ink">{meal.description}</p>
      ) : null}

      {meal.extras.length > 0 ? (
        <section aria-labelledby="extras-heading" className="flex flex-col gap-1">
          <h2 id="extras-heading" className="text-[18px] leading-6 font-bold text-navy">
            Extras
          </h2>
          <ul className="flex flex-col">
            {meal.extras.map((extra) => (
              <ExtraRow
                key={extra.id}
                extra={extra}
                value={chosen[extra.id] ?? 0}
                onChange={(q) => setChosen((c) => ({ ...c, [extra.id]: q }))}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-3 pt-3 pb-3",
          showName ? "" : "sticky bottom-0 -mx-5 border-t border-line bg-white px-5",
        )}
      >
        <div className="flex items-center gap-3">
          <QuantityStepper
            value={quantity}
            min={1}
            max={MAX_LINE_QUANTITY}
            onChange={setQuantity}
            label={meal.name}
            disabled={blocked}
          />
          <p className="flex-1 text-[13px] leading-[18px] font-medium text-ink-muted tabular-nums">
            {formatGhs(unit)} each
          </p>
          {/* for collecting several meals first; the buttons below buy this one now */}
          <Button
            variant="outline"
            size="md"
            disabled={blocked}
            onClick={add}
            aria-label={`Add to cart · ${formatGhs(total)}`}
            className="px-3"
          >
            <ShoppingBag size={18} strokeWidth={1.75} aria-hidden />
            <Plus size={14} strokeWidth={2.25} aria-hidden className="-ml-1.5" />
          </Button>
        </div>
        <Button size="lg" fullWidth disabled={blocked} onClick={() => buy("SELF")}>
          {ownStore
            ? "I'll pay"
            : blocked
              ? (reason ?? "Not available")
              : `I'll pay · ${formatGhs(total)}`}
        </Button>
        <Button
          size="lg"
          variant="outline"
          fullWidth
          disabled={blocked}
          onClick={() => buy("PAY_FOR_ME")}
        >
          <HandCoins size={20} strokeWidth={1.75} aria-hidden />
          Pay for Me
        </Button>
        {communityEnabled ? (
          <Button
            size="lg"
            variant="outline"
            fullWidth
            disabled={blocked}
            onClick={() => buy("COMMUNITY")}
          >
            <Users size={20} strokeWidth={1.75} aria-hidden />
            Ask the community
          </Button>
        ) : null}
        {ownStore ? (
          <p className="text-center text-[13px] leading-[18px] font-medium text-ink-muted">
            {OWN_STORE_MESSAGE}
          </p>
        ) : null}
      </div>
    </div>
  );
}
