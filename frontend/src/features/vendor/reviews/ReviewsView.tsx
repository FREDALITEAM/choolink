"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { ReviewDistribution, ReviewStars } from "@/components/shared/ReviewRating";
import type { VendorReviewDto, VendorReviewSummaryDto } from "@/lib/api/types/review";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatRelative } from "@/lib/format/dates";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";
import { useMyVendor } from "../hooks";

const PAGE_SIZE = 20;

export function ReviewsView() {
  const { active } = useVendor();
  const vendor = useMyVendor(active.id);
  const queryClient = useQueryClient();
  const [unanswered, setUnanswered] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reviews = useInfiniteQuery({
    queryKey: ["vendor", active.id, "reviews", unanswered],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<VendorReviewDto[]>("vendor/reviews", {
        query: {
          page: pageParam,
          limit: PAGE_SIZE,
          ...(unanswered ? { unanswered: true } : {}),
        },
        signal,
      }),
    getNextPageParam: (lastPage) => {
      const current = lastPage.meta?.page ?? 1;
      const totalPages = lastPage.meta?.totalPages;
      return typeof totalPages === "number" && current < totalPages ? current + 1 : undefined;
    },
  });
  const sendReply = useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) =>
      api.post(`vendor/reviews/${id}/reply`, { body: { reply: text } }),
    onSuccess: async () => {
      toast.success("Reply posted");
      setReplyingTo(null);
      setReply("");
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "reviews"] });
    },
  });

  if (reviews.isPending) {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="text-[24px] leading-[30px] font-bold text-navy">Reviews</h1>
          <p className="mt-1 text-[15px] leading-[22px] text-ink-muted">
            See what customers say about your store.
          </p>
        </div>
        <Skeleton className="h-52 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
      </div>
    );
  }
  if (reviews.isError) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[24px] leading-[30px] font-bold text-navy">Reviews</h1>
        <ErrorState
          error={reviews.error}
          onRetry={() => void reviews.refetch()}
          retrying={reviews.isFetching}
        />
      </div>
    );
  }

  const summary = reviews.data.pages[0]?.meta?.summary as VendorReviewSummaryDto | undefined;
  if (!summary) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[24px] leading-[30px] font-bold text-navy">Reviews</h1>
        <ErrorState
          error={new Error("The review summary was not returned.")}
          onRetry={() => void reviews.refetch()}
          retrying={reviews.isFetching}
        />
      </div>
    );
  }

  const items = reviews.data.pages.flatMap((page) => page.data);

  async function submitReply(id: string) {
    const text = reply.trim();
    if (text.length < 2 || text.length > 600 || sendReply.isPending) return;
    setError(null);
    try {
      await sendReply.mutateAsync({ id, text });
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="relative isolate overflow-hidden rounded-2xl bg-brand-navy p-5 text-white shadow-raised sm:p-7">
        {vendor.data?.coverUrl ?? vendor.data?.logoUrl ? (
          <Image
            src={(vendor.data.coverUrl ?? vendor.data.logoUrl) as string}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 1200px"
            unoptimized
            className={
              vendor.data.coverUrl ? "object-cover" : "scale-110 object-cover opacity-55 blur-md"
            }
          />
        ) : null}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-brand-navy-deep/85 via-brand-navy/65 to-brand-navy/45"
        />
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-20 size-64 rounded-full border border-gold/20" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
              Your customers
            </p>
            <h1 className="text-[26px] leading-8 font-extrabold text-white">Reviews</h1>
            <p className="text-[14px] leading-5 text-white/75">
              Listen, learn, and let customers know you appreciate their feedback.
            </p>
          </div>
          {summary.enabled ? (
            <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-3">
              <span className="text-[30px] leading-9 font-extrabold tabular-nums">
                {summary.average ?? "—"}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[12px] leading-4 text-white/75">
                  true average · {summary.count} {summary.count === 1 ? "review" : "reviews"}
                </span>
              </span>
            </div>
          ) : null}
        </div>
      </header>

      {!summary.enabled ? (
        <Card className="p-5">
          <p className="text-[15px] leading-[22px] text-ink-muted">
            Reviews are currently turned off.
          </p>
        </Card>
      ) : (
        <>
          <Card className="grid gap-5 p-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-center md:p-5">
            <div>
              <p className="text-[14px] font-semibold text-navy">Your true average rating</p>
              <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
                This includes every visible review, even before a public rating is shown.
              </p>
            </div>
            <ReviewDistribution distribution={summary.distribution} total={summary.count} />
          </Card>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-6 font-bold text-navy">Customer feedback</h2>
              <p className="text-[13px] leading-[18px] text-ink-muted">
                {summary.repliesEnabled
                  ? "A thoughtful reply can make a customer's day."
                  : "Replies are currently turned off."}
              </p>
            </div>
            <label className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-white px-3 text-[14px] font-semibold text-navy">
              <input
                type="checkbox"
                checked={unanswered}
                onChange={(event) => {
                  setUnanswered(event.target.checked);
                  setReplyingTo(null);
                  setError(null);
                }}
                className="size-4 accent-navy"
              />
              Needs a reply
            </label>
          </div>

          {items.length === 0 ? (
            <EmptyState
              title={unanswered ? "All caught up" : "No reviews yet"}
              description={
                unanswered
                  ? "There are no reviews waiting for a reply."
                  : "Customer reviews will appear here after an order is completed and rated."
              }
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((item) => (
                <li key={item.id}>
                  <Card className="flex flex-col gap-3 p-4 md:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="font-bold text-navy">{item.reviewerName}</p>
                        <p className="text-[12px] leading-4 text-ink-muted">
                          Order {item.orderCode} · {formatRelative(item.createdAt)}
                          {item.edited ? " · Edited" : ""}
                        </p>
                      </div>
                      <ReviewStars rating={item.rating} size="md" />
                    </div>
                    <p className="break-words text-[15px] leading-[22px] text-ink">
                      {item.comment ?? "No written comment."}
                    </p>
                    {item.reply?.text ? (
                      <div className="ml-1 border-l-2 border-gold/60 pl-3">
                        <p className="mb-1 text-[12px] leading-4 font-bold text-navy">
                          Your reply
                        </p>
                        <p className="break-words text-[14px] leading-5 text-ink">
                          {item.reply.text}
                        </p>
                      </div>
                    ) : null}
                    {active.role === "OWNER" && item.canReply && summary.repliesEnabled ? (
                      replyingTo === item.id ? (
                        <div className="flex flex-col gap-3 border-t border-line pt-3">
                          <p className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] leading-5 font-semibold text-navy">
                            Your reply is public and cannot be changed.
                          </p>
                          <FormField label="Your reply" help="Write 2 to 600 characters.">
                            {(control) => (
                              <div className="flex flex-col gap-1">
                                <Textarea
                                  {...control}
                                  value={reply}
                                  minLength={2}
                                  maxLength={600}
                                  rows={3}
                                  disabled={sendReply.isPending}
                                  onChange={(event) => setReply(event.target.value)}
                                  placeholder="Thank the customer or respond thoughtfully…"
                                />
                                <span className="self-end text-[12px] leading-4 text-ink-muted tabular-nums">
                                  {reply.length}/600
                                </span>
                              </div>
                            )}
                          </FormField>
                          {error ? (
                            <p role="alert" className="text-[13px] leading-5 font-semibold text-danger">
                              {error}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-2">
                            <NetworkButton
                              loading={sendReply.isPending}
                              loadingLabel="Posting…"
                              disabled={reply.trim().length < 2 || reply.trim().length > 600}
                              onClick={() => void submitReply(item.id)}
                            >
                              Post reply
                            </NetworkButton>
                            <Button
                              variant="outline"
                              disabled={sendReply.isPending}
                              onClick={() => {
                                setReplyingTo(null);
                                setReply("");
                                setError(null);
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          className="self-start"
                          onClick={() => {
                            setReplyingTo(item.id);
                            setReply("");
                            setError(null);
                          }}
                        >
                          Reply
                        </Button>
                      )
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
        </>
      )}
    </div>
  );
}
