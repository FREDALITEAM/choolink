import { Star } from "lucide-react";
import type { RatingSummaryDto, ReviewDistributionDto } from "@/lib/api/types/review";
import { cn } from "@/lib/utils";

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

export function RatingSummary({
  rating,
  className,
}: {
  rating: RatingSummaryDto | null | undefined;
  className?: string;
}) {
  if (!rating) return null;

  return (
    <span
      className={cn("inline-flex items-center gap-1 text-[13px] leading-5 font-semibold text-ink", className)}
      aria-label={`${rating.average} out of 5, ${rating.count} ${rating.count === 1 ? "review" : "reviews"}`}
    >
      <Star size={15} fill="currentColor" strokeWidth={1.5} className="shrink-0 text-gold-600" aria-hidden />
      <span>{rating.average}</span>
      <span className="font-medium text-ink-muted">({rating.count})</span>
    </span>
  );
}

export function ReviewStars({
  rating,
  size = "sm",
}: {
  rating: number;
  size?: "sm" | "md";
}) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-gold-600"
      role="img"
      aria-label={`${rating} out of 5 stars`}
    >
      {STAR_VALUES.map((value) => (
        <Star
          key={value}
          size={size === "md" ? 20 : 16}
          strokeWidth={1.7}
          fill={value <= rating ? "currentColor" : "none"}
          aria-hidden
        />
      ))}
    </span>
  );
}

export function StarRatingInput({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Your rating" className="flex items-center gap-1">
      {STAR_VALUES.map((star) => (
        <button
          key={star}
          type="button"
          aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
          aria-pressed={value === star}
          disabled={disabled}
          onClick={() => onChange(star)}
          className="grid size-11 place-items-center rounded-lg text-gold-600 transition-colors hover:bg-gold-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Star
            size={28}
            strokeWidth={1.7}
            fill={star <= value ? "currentColor" : "none"}
            aria-hidden
          />
        </button>
      ))}
    </div>
  );
}

export function ReviewDistribution({
  distribution,
  total,
}: {
  distribution: ReviewDistributionDto | null | undefined;
  total: number;
}) {
  if (!distribution) return null;

  return (
    <ol className="flex flex-col gap-1.5" aria-label="Reviews by star rating">
      {[5, 4, 3, 2, 1].map((stars) => {
        const count = distribution[String(stars) as keyof ReviewDistributionDto];
        const width = total > 0 && Number.isFinite(count) ? `${Math.min(100, (count / total) * 100)}%` : "0%";
        return (
          <li key={stars} className="grid grid-cols-[2.25rem_minmax(0,1fr)_2rem] items-center gap-2 text-[12px] leading-4 text-ink-muted">
            <span>{stars} star</span>
            <span className="h-2 overflow-hidden rounded-full bg-navy-100" aria-hidden="true">
              <span className="block h-full rounded-full bg-gold" style={{ width }} />
            </span>
            <span className="text-right tabular-nums">{Number.isFinite(count) ? count : "-"}</span>
          </li>
        );
      })}
    </ol>
  );
}
