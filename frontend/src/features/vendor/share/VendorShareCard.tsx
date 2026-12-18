"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api/client";
import type { VendorShareDto } from "@/lib/api/types/engagement";
import { useSetting } from "@/lib/config/ConfigProvider";
import { toast } from "@/lib/toast";

const INITIAL_MEAL_LINKS = 5;

const whatsappShareUrl = (url: string) =>
  `https://api.whatsapp.com/send?text=${encodeURIComponent(url)}`;

export function VendorShareCard({ vendorId }: { vendorId: string }) {
  const sharingEnabled = useSetting("sharing.enabled", false);
  const share = useQuery({
    queryKey: ["vendor-share", vendorId],
    enabled: sharingEnabled,
    staleTime: 60_000,
    queryFn: async ({ signal }) =>
      (await api.get<VendorShareDto>("vendor/share", { vendorId, signal })).data,
  });
  const [copied, setCopied] = useState<string | null>(null);
  const [showAllMeals, setShowAllMeals] = useState(false);

  if (!sharingEnabled || share.data?.enabled === false) return null;
  if (share.isPending) return <Skeleton className="h-48 rounded-2xl" />;
  if (share.isError) {
    return <ErrorState error={share.error} onRetry={() => void share.refetch()} />;
  }
  if (!share.data?.store) return null;

  async function copy(key: string, text: string, url: string) {
    try {
      await navigator.clipboard.writeText(text ? `${text} ${url}` : url);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    } catch (error) {
      toast.error(error);
    }
  }

  const { store, topMeals, periodDays } = share.data;
  const visibleMeals = showAllMeals ? topMeals : topMeals.slice(0, INITIAL_MEAL_LINKS);
  return (
    <Card className="flex flex-col gap-4 border-gold/30 bg-gold-100/40 p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Share your store</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            Your store link was opened {store.clicks} {store.clicks === 1 ? "time" : "times"} in the
            last {periodDays} days.
          </p>
          <p className="mt-2 break-all rounded-lg bg-white/80 px-3 py-2 text-[13px] leading-5 text-ink">
            {store.shortUrl}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void copy("store", store.text, store.shortUrl)}
        >
          {copied === "store" ? (
            <Check size={16} strokeWidth={1.8} aria-hidden />
          ) : (
            <Copy size={16} strokeWidth={1.8} aria-hidden />
          )}
          {copied === "store" ? "Copied" : "Copy store link"}
        </Button>
      </div>
      {store.shortUrl ? (
        <a
          href={whatsappShareUrl(store.shortUrl)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-1.5 text-[14px] font-semibold text-navy underline underline-offset-2"
        >
          Share store on WhatsApp
          <ExternalLink size={15} strokeWidth={1.8} aria-hidden />
        </a>
      ) : null}
      {topMeals.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-gold/30 pt-3">
          <div>
            <h3 className="text-[15px] leading-5 font-bold text-navy">Popular meal links</h3>
            <p className="text-[12px] leading-4 text-ink-muted">
              {share.data.mealClicks} meal-link opens in the last {periodDays} days.
            </p>
          </div>
          <ul
            id={`popular-meal-links-${vendorId}`}
            className={`flex flex-col divide-y divide-line ${
              showAllMeals ? "max-h-80 overflow-y-auto overscroll-contain pr-1" : ""
            }`}
          >
            {visibleMeals.map((meal) => (
              <li
                key={meal.mealId}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-navy">{meal.name}</p>
                  <p className="text-[12px] leading-4 text-ink-muted">
                    {meal.clicks} {meal.clicks === 1 ? "open" : "opens"}
                  </p>
                  <p className="break-all text-[12px] leading-4 text-ink-muted">{meal.shortUrl}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void copy(`meal:${meal.mealId}`, meal.text ?? "", meal.shortUrl)
                    }
                  >
                    {copied === `meal:${meal.mealId}` ? (
                      <Check size={15} strokeWidth={1.8} aria-hidden />
                    ) : (
                      <Copy size={15} strokeWidth={1.8} aria-hidden />
                    )}
                    {copied === `meal:${meal.mealId}` ? "Copied" : "Copy"}
                  </Button>
                  {meal.shortUrl ? (
                    <a
                      href={whatsappShareUrl(meal.shortUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center rounded-lg border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-navy-50"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {topMeals.length > INITIAL_MEAL_LINKS ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showAllMeals}
              aria-controls={`popular-meal-links-${vendorId}`}
              onClick={() => setShowAllMeals((current) => !current)}
            >
              {showAllMeals ? "Show fewer" : `Show all ${topMeals.length} meal links`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
