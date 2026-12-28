"use client";

import { useSetting } from "@/lib/config/ConfigProvider";

export function StockLeft({ value }: { value?: number | null }) {
  const enabled = useSetting("menu.stock_tracking", false);
  if (!enabled || value == null || value <= 0) return null;

  return (
    <span className="inline-flex w-fit items-center rounded-full border border-warning/30 bg-warning-50 px-2 py-0.5 text-[11px] leading-4 font-bold text-warning">
      Only {value} left
    </span>
  );
}
