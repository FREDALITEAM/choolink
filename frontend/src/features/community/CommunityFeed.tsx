"use client";

import { HeartHandshake } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import type { CommunityRequestDto } from "@/lib/api/types/community";
import type { ApiMeta } from "@/lib/api/types/common";
import { useCommunityFeed } from "./hooks";
import { RequestCard } from "./RequestCard";

type Props = { first: CommunityRequestDto[]; firstMeta: ApiMeta };

export function CommunityExplainer() {
  return (
    <Card className="flex flex-col gap-4 border-gold/30 bg-gold-100/70 p-4 sm:flex-row sm:items-start sm:p-5">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-navy shadow-card">
        <HeartHandshake size={24} strokeWidth={1.75} aria-hidden />
      </span>
      <div className="flex flex-col gap-2 text-[14px] leading-[21px] text-ink sm:text-[15px] sm:leading-[22px]">
        <p className="font-bold text-navy">How community meals work</p>
        <p>
          People post a meal they need. One kind person pays for the whole meal, straight to the
          vendor through Paystack. Requests are anonymous unless the person chooses to show a name,
          and nobody&apos;s phone number or address is ever shown.
        </p>
      </div>
    </Card>
  );
}

/** The public feed: the first page comes from the server and is refreshed here at once; later pages load on demand. */
export function CommunityFeed({ first, firstMeta }: Props) {
  const feed = useCommunityFeed(first, firstMeta);
  const seen = new Set<string>();
  // A request can move between pages while new ones arrive: show each once.
  const items = feed.data.pages
    .flatMap((p) => p.data)
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  const canLoadMore = Boolean(feed.hasNextPage);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-line bg-white p-3 shadow-card sm:p-5">
        <EmptyState
          title="No open requests right now."
          description="That's a good thing. Check back later."
        />
      </div>
    );
  }

  return (
    <section
      aria-labelledby="community-requests"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-4 shadow-card sm:gap-5 sm:p-5"
    >
      <div className="flex items-end justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="community-requests" className="text-[18px] leading-6 font-bold text-navy">
            Open meal requests
          </h2>
          <p className="text-[13px] leading-[18px] text-ink-muted">
            Every contribution helps bring a meal closer.
          </p>
        </div>
        <span className="hidden rounded-full bg-navy-50 px-3 py-1 text-[12px] leading-4 font-semibold text-navy tabular-nums sm:inline-flex">
          {items.length} {items.length === 1 ? "request" : "requests"}
        </span>
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((r) => (
          <li key={r.id}>
            <RequestCard request={r} />
          </li>
        ))}
      </ul>
      {canLoadMore ? (
        <div className="flex justify-center pt-1">
          <Button
            variant="outline"
            loading={feed.isFetchingNextPage}
            loadingLabel="Loading more…"
            onClick={() => void feed.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </section>
  );
}
