"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormField } from "@/components/ui/FormField";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Textarea } from "@/components/ui/Textarea";
import { ReviewStars, StarRatingInput } from "@/components/shared/ReviewRating";
import type { OrderDto } from "@/lib/api/types/order";
import { errorMessage } from "@/lib/api/errors";
import { useSaveOrderReview } from "./hooks";

export function OrderReviewCard({ order }: { order: OrderDto }) {
  const state = order.review;
  const review = state?.review;
  const saveReview = useSaveOrderReview(order.id);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!state?.enabled || (!review && !state.canReview)) return null;

  const formOpen = editing || (!review && state.canReview);

  async function submit() {
    if (rating < 1 || rating > 5 || saveReview.isPending) return;
    setError(null);
    try {
      await saveReview.mutateAsync({ rating, comment: comment.trim() || null });
      setEditing(false);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  function edit() {
    if (!review) return;
    setRating(review.rating);
    setComment(review.comment ?? "");
    setError(null);
    setEditing(true);
  }

  return (
    <Card className="relative overflow-hidden border-gold/30 bg-gradient-to-br from-surface via-surface to-gold-100/40 p-4 sm:p-5">
      <div aria-hidden className="pointer-events-none absolute -top-14 -right-10 size-36 rounded-full bg-gold-100/70 blur-2xl" />
      <div className="relative flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-[18px] leading-6 font-bold text-navy">
              {review ? "Your review" : "How was your order?"}
            </h2>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              Your feedback helps other people choose where to eat.
            </p>
          </div>
          {review && !formOpen && state.canEdit ? (
            <Button variant="outline" size="sm" onClick={edit}>
              Edit
            </Button>
          ) : null}
        </div>

        {review && !formOpen ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <ReviewStars rating={review.rating} size="md" />
              {review.edited ? <Badge tone="neutral">Edited</Badge> : null}
            </div>
            {review.comment ? (
              <p className="break-words text-[15px] leading-[22px] text-ink">{review.comment}</p>
            ) : null}
            {review.hidden ? (
              <p className="rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-[13px] leading-5 font-medium text-navy">
                This review was hidden by ChooLink.
              </p>
            ) : null}
            {review.reply?.text ? (
              <div className="ml-1 border-l-2 border-gold/60 pl-3">
                <p className="mb-1 text-[12px] leading-4 font-bold text-navy">
                  Reply from the store
                </p>
                <p className="break-words text-[14px] leading-5 text-ink">{review.reply.text}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {formOpen ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-[13px] leading-[18px] font-semibold text-ink">Your rating</span>
              <StarRatingInput value={rating} onChange={setRating} disabled={saveReview.isPending} />
            </div>
            <FormField
              label="Comment (optional)"
              help="Share what you liked or what could be better."
            >
              {(control) => (
                <div className="flex flex-col gap-1">
                  <Textarea
                    {...control}
                    value={comment}
                    maxLength={600}
                    rows={4}
                    disabled={saveReview.isPending}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Tell us about your meal and experience…"
                  />
                  <span className="self-end text-[12px] leading-4 text-ink-muted tabular-nums">
                    {comment.length}/600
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
                loading={saveReview.isPending}
                loadingLabel="Submitting…"
                disabled={rating < 1 || rating > 5}
                onClick={() => void submit()}
              >
                Submit review
              </NetworkButton>
              {editing ? (
                <Button
                  variant="outline"
                  disabled={saveReview.isPending}
                  onClick={() => {
                    setEditing(false);
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
