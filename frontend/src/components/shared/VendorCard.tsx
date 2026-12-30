import Link from "next/link";
import Image from "next/image";
import { Bike, Clock, Store } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import type { VendorCardDto } from "@/lib/api/types/marketplace";
import { vendorHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { RatingSummary } from "./ReviewRating";
import { FavouriteButton } from "@/features/favourites/FavouriteButton";

type Props = { vendor: VendorCardDto; className?: string };

/** Cover strip (or navy-50), logo avatar, name, area, open state, prep time and the pickup/delivery icons. */
export function VendorCard({ vendor, className }: Props) {
  return (
    <article
      className={cn(
        "relative overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-colors hover:border-navy/40",
        className,
      )}
    >
      <div className="relative h-20 bg-navy-50">
        {vendor.coverUrl ? (
          <Image
            src={vendor.coverUrl}
            alt=""
            fill
            sizes="(min-width: 768px) 33vw, 100vw"
            unoptimized
            className="object-cover"
          />
        ) : null}
        <FavouriteButton
          kind="vendor"
          id={vendor.id}
          className="absolute top-2 right-2"
        />
      </div>
      <div className="flex gap-3 p-3">
        <Avatar
          name={vendor.name}
          src={vendor.logoUrl}
          size="lg"
          className="-mt-9 border-2 border-surface"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="line-clamp-1 text-[15px] leading-5 font-semibold text-navy">
            <Link
              href={vendorHref(vendor.slug)}
              className="rounded-sm after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-gold"
            >
              {vendor.name}
            </Link>
          </h3>
          <p className="line-clamp-1 text-[13px] leading-[18px] font-medium text-ink-muted">
            {vendor.area}, {vendor.town}
          </p>
          <RatingSummary rating={vendor.rating} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <Badge tone={vendor.isOpen ? "success" : "neutral"}>
              {vendor.isOpen ? "Open now" : "Closed"}
            </Badge>
            {vendor.avgPrepMinutes ? (
              <span className="inline-flex items-center gap-1 text-[13px] leading-[18px] font-medium text-ink-muted">
                <Clock size={16} strokeWidth={1.75} aria-hidden />
                {vendor.avgPrepMinutes} min
              </span>
            ) : null}
            {vendor.pickupEnabled ? (
              <span className="inline-flex items-center gap-1 text-[13px] leading-[18px] font-medium text-ink-muted">
                <Store size={16} strokeWidth={1.75} aria-hidden />
                Pickup
              </span>
            ) : null}
            {vendor.deliveryEnabled ? (
              <span className="inline-flex items-center gap-1 text-[13px] leading-[18px] font-medium text-ink-muted">
                <Bike size={16} strokeWidth={1.75} aria-hidden />
                Delivery
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {vendor.label ? (
        <Badge tone="gold" className="absolute top-2 left-2 normal-case">
          {vendor.label}
        </Badge>
      ) : null}
    </article>
  );
}
