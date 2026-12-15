"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { PublicReviewSummaryDto, ReviewDto } from "@/lib/api/types/review";
import { api } from "@/lib/api/client";
import { formatRelative } from "@/lib/format/dates";
import { useSetting } from "@/lib/config/ConfigProvider";
import { ReviewDistribution, ReviewStars, RatingSummary } from "@/components/shared/ReviewRating";

const PAGE_SIZE = 8;

export function ReviewsSection({ slug }: { slug: string }) {
  const enabled = useSetting("reviews.enabled", false);
  const reviews = useInfiniteQuery({
    queryKey: ["marketplace", "vendor-reviews", slug],
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<ReviewDto[]>(`marketplace/vendors/${encodeURIComponent(slug)}/reviews`, {
        query: { page: pageParam, limit: PAGE_SIZE },
        signal,
      }),
    getNextPageParam: (lastPage) => {
      const current = lastPage.meta?.page ?? 1;
      const totalPages = lastPage.meta?.totalPages;
      return typeof totalPages === "number" && current < totalPages ? current + 1 : undefined;
    },
  });

  if (!enabled) return null;

  if (reviews.isPending) {
    return (
      <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
        <h2 id="reviews-heading" className="text-[20px] leading-7 font-bold text-navy">
          Reviews
        </h2>
        <Skeleton className="h-52 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
      </section>
    );
  }

  if (reviews.isError) {
    return (
      <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
        <h2 id="reviews-heading" className="text-[20px] leading-7 font-bold text-navy">
          Reviews
        </h2>
        <ErrorState
          error={reviews.error}
          onRetry={() => void reviews.refetch()}
          retrying={reviews.isFetching}
        />
      </section>
    );
  }

  const summary = reviews.data.pages[0]?.meta?.summary as PublicReviewSummaryDto | undefined;
  if (!summary) {
    return (
      <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
        <h2 id="reviews-heading" className="text-[20px] leading-7 font-bold text-navy">
          Reviews
        </h2>
        <ErrorState
          error={new Error("The review summary was not returned.")}
          onRetry={() => void reviews.refetch()}
          retrying={reviews.isFetching}
        />
      </section>
    );
  }

  if (!summary.enabled) return null;

  const items = reviews.data.pages.flatMap((page) => page.data);

  return (
    <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="reviews-heading" className="text-[20px] leading-7 font-bold text-navy">
            Reviews
          </h2>
          <p className="text-[13px] leading-[18px] text-ink-muted">
            {summary.count} {summary.count === 1 ? "review" : "reviews"}
          </p>
        </div>
        <RatingSummary rating={summary.rating} />
      </div>

      <Card className="grid gap-5 p-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-center md:p-5">
        <div className="flex flex-col gap-1">
          {summary.rating ? (
            <>
              <p className="text-[32px] leading-9 font-extrabold tracking-tight text-navy">
                {summary.rating.average}
                <span className="ml-1 text-[16px] font-semibold text-ink-muted">/ 5</span>
              </p>
              <p className="text-[13px] leading-[18px] text-ink-muted">
                Based on {summary.rating.count} {summary.rating.count === 1 ? "review" : "reviews"}
              </p>
            </>
          ) : (
            <p className="text-[15px] leading-[22px] font-medium text-ink-muted">
              This store is building its review history.
            </p>
          )}
        </div>
        <ReviewDistribution distribution={summary.distribution} total={summary.count} />
      </Card>

      {items.length === 0 ? (
        <EmptyState title="No reviews yet" />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((review) => (
            <li key={review.id}>
              <Card className="flex flex-col gap-3 p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="truncate text-[15px] leading-5 font-bold text-navy">
                      {review.reviewerName}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-4 text-ink-muted">
                      <ReviewStars rating={review.rating} />
                      <time dateTime={review.createdAt}>{formatRelative(review.createdAt)}</time>
                      {review.edited ? <span>Edited</span> : null}
                    </div>
                  </div>
                </div>
                <p className="break-words text-[15px] leading-[22px] text-ink">
                  {review.comment ?? "No written comment."}
                </p>
                {review.reply?.text ? (
                  <div className="ml-2 border-l-2 border-gold/60 pl-3 sm:ml-4">
                    <p className="mb-1 text-[12px] leading-4 font-bold text-navy">
                      Reply from the store
                    </p>
                    <p className="break-words text-[14px] leading-5 text-ink">
                      {review.reply.text}
                    </p>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {reviews.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          disabled={reviews.isFetchingNextPage}
          onClick={() => void reviews.fetchNextPage()}
        >
          {reviews.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      ) : null}
    </section>
  );
}
