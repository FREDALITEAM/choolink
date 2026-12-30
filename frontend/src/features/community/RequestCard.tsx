"use client";

import Link from "next/link";
import type { Route } from "next";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { FoodImage } from "@/components/shared/FoodImage";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import type { CommunityRequestDto } from "@/lib/api/types/community";
import { formatGhs } from "@/lib/format/money";
import { Bike, MapPin, Store } from "lucide-react";

/** One public request: who (or "Someone"), the meal, the vendor, the amount still needed and the time left. */
export function RequestCard({ request }: { request: CommunityRequestDto }) {
  return (
    <article className="group/request relative flex h-full gap-3 rounded-2xl border border-line bg-surface p-3 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-navy/40 hover:shadow-raised sm:gap-4 sm:p-4">
      <div className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-navy-50 sm:size-28">
        <FoodImage
          src={request.imageUrl}
          sizes="(min-width: 640px) 112px, 96px"
          className="transition-transform duration-300 group-hover/request:scale-105"
        />
        <span className="absolute bottom-1.5 left-1.5 grid size-7 place-items-center rounded-full border border-line/70 bg-surface/90 text-navy shadow-card">
          {request.fulfilment === "DELIVERY" ? (
            <Bike size={15} strokeWidth={1.8} aria-hidden />
          ) : (
            <Store size={15} strokeWidth={1.8} aria-hidden />
          )}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] leading-4 font-semibold text-ink-muted">
            {request.displayName ?? "Someone"} is asking for a meal
          </p>
          {request.status === "OPEN" ? (
            request.someoneIsPaying ? (
              <Badge tone="info">Being paid</Badge>
            ) : null
          ) : (
            <StatusBadge kind="community" status={request.status} />
          )}
        </div>
        <h3 className="line-clamp-2 text-[15px] leading-5 font-semibold text-ink">
          <Link
            href={`/community/${request.id}` as Route}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-gold"
          >
            {request.mealSummary}
          </Link>
        </h3>
        <p className="flex min-w-0 items-center gap-1 text-[12px] leading-4 text-ink-muted">
          <MapPin size={13} strokeWidth={1.8} aria-hidden className="shrink-0" />
          <span className="line-clamp-1">
            {request.vendor.name} · {request.vendor.area}, {request.vendor.town}
          </span>
        </p>
        {request.story ? (
          <p className="line-clamp-2 text-[12px] leading-[17px] text-ink-muted">{request.story}</p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-end justify-between gap-2 border-t border-line pt-2">
          <span className="flex flex-col gap-0.5">
            <span className="text-[11px] leading-4 font-semibold tracking-wide text-ink-muted uppercase">
              Still needed
            </span>
            <span className="text-[16px] leading-5 font-extrabold text-navy tabular-nums">
              {formatGhs(request.remainingGhs)}
            </span>
          </span>
          {request.status === "OPEN" ? (
            <CountdownPill until={request.expiresAt} purpose="left on this request" />
          ) : null}
        </div>
      </div>
    </article>
  );
}
