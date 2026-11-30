"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatRelative } from "@/lib/format/dates";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { useThankYous } from "./hooks";
import { ThankYouCard } from "./ThankYouCard";

export function ThankYousView() {
  const thanks = useThankYous();
  const now = useNowMinute();
  const [highlight, setHighlight] = useState<string | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("highlight");
    if (!id) return;
    const timer = window.setTimeout(() => {
      setHighlight(id);
      document
        .getElementById(`thank-you-${CSS.escape(id)}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [thanks.data]);

  const items = [...(thanks.data ?? [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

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
          {items.map((t) => (
            <li key={t.id} id={`thank-you-${t.id}`}>
              <ThankYouCard
                senderName={t.fromName}
                message={t.message}
                meals={t.meals ?? ""}
                vendorName={t.vendorName}
                className={highlight === t.id ? "ring-2 ring-gold ring-offset-2" : ""}
              />
              <p className="mt-1 px-2 text-[12px] text-ink-muted">
                {now !== null ? formatRelative(t.createdAt, new Date(now)) : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
