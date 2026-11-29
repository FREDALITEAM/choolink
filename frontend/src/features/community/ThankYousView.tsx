"use client";

import { Heart } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatRelative } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useThankYous } from "./hooks";

export function ThankYousView() {
  const thanks = useThankYous();
  const now = useNowMinute();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Thank-yous
      </h1>
      <p className="-mt-2 text-[15px] text-ink-muted">
        Messages from people whose meal you paid for.
      </p>
      {thanks.isPending ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : thanks.isError ? (
        <ErrorState error={thanks.error} onRetry={() => void thanks.refetch()} />
      ) : thanks.data.length === 0 ? (
        <EmptyState
          title="No thank-yous yet"
          description="When you pay for someone's meal and they say thanks, it shows up here."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {thanks.data.map((t) => (
            <li key={t.id}>
              <Card className="flex gap-3 p-4">
                <Heart
                  size={20}
                  strokeWidth={1.75}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-gold"
                />
                <figure className="flex flex-col gap-1">
                  <blockquote className="text-[15px] leading-[22px] text-ink">
                    &ldquo;{t.message}&rdquo;
                  </blockquote>
                  <figcaption className="text-[13px] leading-[18px] font-medium text-ink-muted">
                    {t.fromName}
                    {now !== null ? ` · ${formatRelative(t.createdAt, new Date(now))}` : ""}
                  </figcaption>
                </figure>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
