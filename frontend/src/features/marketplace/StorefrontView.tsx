"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Bike, Clock, MapPin, Store } from "lucide-react";
import { MealGrid } from "@/components/customer/MealCards";
import { HorizontalScroller } from "@/components/shared/HorizontalScroller";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { StorefrontDto } from "@/lib/api/types/marketplace";
import { dayName, shortTime } from "@/lib/format/hours";
import { formatGhs } from "@/lib/format/money";
import { formatDate } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { cn } from "@/lib/utils";
import { useSetting } from "@/lib/config/ConfigProvider";
import { RatingSummary } from "@/components/shared/ReviewRating";
import { ReviewsSection } from "./ReviewsSection";
import { mealToCard } from "./mappers";
import { closedReason } from "./storeState";
import { FavouriteButton } from "@/features/favourites/FavouriteButton";
import { ShareButton } from "@/components/shared/ShareButton";
import { StartGroupOrder } from "@/features/group-orders/StartGroupOrder";

const DAYS = [1, 2, 3, 4, 5, 6, 0] as const;

function OpeningHours({ hours }: { hours: StorefrontDto["vendor"]["hours"] }) {
  const now = useNowMinute();
  const today = now === null ? -1 : new Date(now).getUTCDay();

  if (hours.length === 0) {
    return (
      <p className="text-[15px] text-ink-muted">
        Opening hours are not set. Check the open state above.
      </p>
    );
  }
  return (
    <dl className="flex flex-col">
      {DAYS.map((day) => {
        const ranges = hours
          .filter((h) => h.dayOfWeek === day)
          .sort((a, b) => a.opensAt.localeCompare(b.opensAt));
        return (
          <div
            key={day}
            aria-current={day === today ? "date" : undefined}
            className={cn(
              "flex justify-between gap-4 rounded-lg px-3 py-2 text-[15px]",
              day === today && "bg-gold-100 font-semibold text-navy",
            )}
          >
            <dt>
              {dayName(day)}
              {day === today ? " (today)" : ""}
            </dt>
            <dd className="tabular-nums">
              {ranges.length > 0
                ? ranges
                    .map((r) => `${shortTime(r.opensAt)} to ${shortTime(r.closesAt)}`)
                    .join(", ")
                : "Closed"}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function MenuNav({ sections }: { sections: { id: string; name: string }[] }) {
  const [active, setActive] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id.replace("menu-", ""));
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );
    for (const section of sections) {
      const el = document.getElementById(`menu-${section.id}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sections]);

  return (
    <nav
      aria-label="Menu categories"
      className="sticky top-14 z-20 -mx-4 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur md:top-16 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8"
    >
      <HorizontalScroller label="Jump to a category">
        {sections.map((section) => (
          <a
            key={section.id}
            href={`#menu-${section.id}`}
            aria-current={active === section.id ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              document
                .getElementById(`menu-${section.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className={cn(
              "inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-[15px] font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              active === section.id
                ? "border-brand-navy bg-brand-navy text-white"
                : "border-line bg-surface text-navy hover:bg-navy-50",
            )}
          >
            {section.name}
          </a>
        ))}
      </HorizontalScroller>
    </nav>
  );
}

export function StorefrontView({ data }: { data: StorefrontDto }) {
  const { vendor, deliveryZones, menu } = data;
  const reviewsEnabled = useSetting("reviews.enabled", false);
  const now = useNowMinute();
  const [shareOpen, setShareOpen] = useState(false);
  const reason = closedReason(vendor.availability, vendor.hours, now);
  const sections = menu.map((s) => ({ id: s.categoryId ?? "other", name: s.categoryName }));

  return (
    <div className="flex flex-col gap-6">
      <header className="overflow-hidden rounded-xl border border-line bg-white shadow-card">
        <div className="relative h-32 bg-navy-50 md:h-48">
          {vendor.coverUrl ? (
            <Image
              src={vendor.coverUrl}
              alt=""
              fill
              sizes="(min-width: 1200px) 1136px, 100vw"
              unoptimized
              priority
              className="object-cover"
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-3 p-4 md:p-6">
          <div className="-mt-12 flex items-end gap-3 md:-mt-14">
            <Avatar
              name={vendor.name}
              src={vendor.logoUrl}
              size="xl"
              className="size-20 border-4 border-surface md:size-24"
            />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-start justify-between gap-3">
              <h1 className="min-w-0 text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
                {vendor.name}
              </h1>
              <div className="flex shrink-0 items-start gap-2">
                <ShareButton kind="vendor" slug={vendor.slug} onExpandedChange={setShareOpen} />
                {!shareOpen ? <FavouriteButton kind="vendor" id={vendor.id} /> : null}
              </div>
            </div>
            <p className="flex items-center gap-1 text-[15px] text-ink-muted">
              <MapPin size={16} strokeWidth={1.75} aria-hidden />
              {vendor.location.area}, {vendor.location.town}
            </p>
            {reviewsEnabled ? <RatingSummary rating={vendor.rating} /> : null}
          </div>
          {vendor.description ? (
            <p className="max-w-prose text-[15px] leading-[22px] text-ink">{vendor.description}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-[18px] font-medium text-ink-muted">
            {reason ? (
              <Badge tone="neutral">{reason}</Badge>
            ) : (
              <Badge tone="success">Open now</Badge>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock size={16} strokeWidth={1.75} aria-hidden />
              About {vendor.avgPrepMinutes} min
            </span>
            {vendor.pickupEnabled ? (
              <span className="inline-flex items-center gap-1">
                <Store size={16} strokeWidth={1.75} aria-hidden />
                Pickup
              </span>
            ) : null}
            {vendor.deliveryEnabled ? (
              <span className="inline-flex items-center gap-1">
                <Bike size={16} strokeWidth={1.75} aria-hidden />
                Delivery
              </span>
            ) : null}
          </div>
          {vendor.pickupEnabled && vendor.pickupInstructions ? (
            <p className="text-[13px] leading-[18px] text-ink-muted">
              Pickup: {vendor.pickupInstructions}
            </p>
          ) : null}
          <Button
            className="w-fit"
            onClick={() =>
              document
                .getElementById("menu")
                ?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            Shop from this vendor
          </Button>
          <StartGroupOrder vendor={vendor} deliveryZones={deliveryZones} />
        </div>
      </header>

      {vendor.closure ? (
        <aside
          role="status"
          className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-50 px-4 py-3.5 text-warning"
        >
          <Store size={20} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          <div className="flex flex-col gap-0.5">
            <p className="font-bold">This store is temporarily closed</p>
            <p className="text-[14px] leading-5 text-ink">
              {vendor.closure.reason ? `${vendor.closure.reason}. ` : ""}
              Back on{" "}
              {formatDate(
                vendor.closure.until.length === 10
                  ? `${vendor.closure.until}T12:00:00Z`
                  : vendor.closure.until,
              )}
              .
            </p>
          </div>
        </aside>
      ) : null}

      {reviewsEnabled ? <ReviewsSection slug={vendor.slug} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 text-[18px] leading-6 font-bold text-navy">Opening hours</h2>
          <OpeningHours hours={vendor.hours} />
        </Card>
        {deliveryZones.length > 0 ? (
          <Card className="p-4">
            <h2 className="mb-2 text-[18px] leading-6 font-bold text-navy">Delivery areas</h2>
            <ul className="flex flex-col divide-y divide-line">
              {deliveryZones.map((zone) => (
                <li
                  key={zone.id}
                  className="flex items-baseline justify-between gap-4 py-2 text-[15px]"
                >
                  <span className="flex flex-col">
                    <span className="font-semibold text-ink">{zone.name}</span>
                    {zone.minOrderGhs !== "0.00" ? (
                      <span className="text-[13px] leading-[18px] text-ink-muted">
                        Minimum order {formatGhs(zone.minOrderGhs)}
                      </span>
                    ) : null}
                  </span>
                  <span className="font-semibold text-navy tabular-nums">
                    {formatGhs(zone.feeGhs)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>

      <section id="menu" aria-label="Menu" className="flex scroll-mt-20 flex-col gap-4">
        {menu.length === 0 ? (
          <p className="rounded-xl border border-line bg-white p-5 text-[15px] text-ink-muted">
            This vendor has not added any meals yet.
          </p>
        ) : (
          <>
            {sections.length > 1 ? <MenuNav sections={sections} /> : null}
            {menu.map((section, index) => (
              <div
                key={sections[index].id}
                id={`menu-${sections[index].id}`}
                className="flex scroll-mt-32 flex-col gap-3"
              >
                <h2 className="text-[18px] leading-6 font-bold text-navy md:text-[20px] md:leading-[26px]">
                  {section.categoryName}
                </h2>
                <MealGrid meals={section.meals.map((meal) => mealToCard(meal, vendor))} />
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
