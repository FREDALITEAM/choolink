"use client";

import { useSyncExternalStore } from "react";
import { Badge } from "@/components/ui/Badge";
import { Price } from "@/components/shared/Price";
import type { MealDealDto } from "@/lib/api/types/marketplace";
import { useSetting } from "@/lib/config/ConfigProvider";
import { formatGhs } from "@/lib/format/money";
import { cn } from "@/lib/utils";

type Props = {
  priceGhs: string;
  regularPriceGhs?: string | null;
  deal?: MealDealDto | { regularUnitPriceGhs: string; endsAt?: string | null } | null;
  size?: "feature" | "card" | "detail" | "inline";
  className?: string;
};

function localTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function subscribeToNothing() {
  return () => {};
}

export function DealPrice({ priceGhs, regularPriceGhs, deal, size = "inline", className }: Props) {
  const enabled = useSetting("deals.enabled", false);
  const dealRegularPrice =
    deal && "regularUnitPriceGhs" in deal ? deal.regularUnitPriceGhs : regularPriceGhs;
  const dealPercentOff = deal && "percentOff" in deal ? deal.percentOff : null;
  const dealEndsAt = deal?.endsAt ?? null;
  const portionsLeft = deal && "portionsLeft" in deal ? deal.portionsLeft : null;
  const endsAt = useSyncExternalStore(
    subscribeToNothing,
    () => localTime(dealEndsAt),
    () => null,
  );

  if (!enabled || !deal || !dealRegularPrice) {
    return <Price value={priceGhs} size={size} className={className} />;
  }

  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-0.5", className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Price
          value={dealRegularPrice}
          size={size === "feature" ? "card" : size}
          className="text-ink-muted line-through decoration-ink-muted/70"
        />
        <Badge tone="gold" className="px-2 py-0 text-[10px] leading-4">
          {dealPercentOff ? `−${dealPercentOff}%` : "Deal"}
        </Badge>
      </div>
      <Price value={priceGhs} size={size} className="text-gold-700 font-extrabold" />
      {endsAt ? (
        <span className="text-[11px] leading-4 font-medium text-ink-muted">Ends {endsAt}</span>
      ) : null}
      {typeof portionsLeft === "number" && portionsLeft <= 10 ? (
        <span className="text-[11px] leading-4 font-semibold text-warning">
          Only {portionsLeft} left at this price
        </span>
      ) : null}
      <span className="sr-only">Regular price {formatGhs(dealRegularPrice)}</span>
    </div>
  );
}
