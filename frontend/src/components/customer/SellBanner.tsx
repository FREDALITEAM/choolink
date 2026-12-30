"use client";

import type { Route } from "next";
import Link from "next/link";
import { ArrowRight, CookingPot } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useMe } from "@/features/auth/hooks";

/** The landing page's closing banner: an invitation to sell, or, for someone who already sells, the way back to their workspace. */
export function SellBanner() {
  const { data: me } = useMe();
  const isVendor = (me?.vendors.length ?? 0) > 0;

  return (
    <section
      aria-labelledby="sell"
      className="relative isolate flex flex-col gap-6 overflow-hidden rounded-2xl bg-brand-navy p-5 shadow-raised sm:p-7 md:flex-row md:items-center md:justify-between md:gap-8 md:p-9"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 -bottom-36 size-80 rounded-full border border-white/10"
      />
      <div className="relative z-10 flex items-center gap-4 sm:gap-5">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-gold/30 bg-white/10 text-gold sm:size-16">
          <CookingPot size={29} strokeWidth={1.6} aria-hidden />
        </span>
        <div className="flex flex-col gap-1.5">
          <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            {isVendor ? "Your business on ChooLink" : "For local food makers"}
          </p>
          <h2
            id="sell"
            className="text-[20px] leading-6 font-bold text-white sm:text-[24px] sm:leading-7"
          >
            {isVendor ? "Your vendor workspace" : "Bring your kitchen to the neighbourhood"}
          </h2>
          <p className="max-w-xl text-[14px] leading-[21px] text-white/75 sm:text-[15px] sm:leading-[22px]">
            {isVendor
              ? "Manage your orders, menu and storefront in one place."
              : "Share your food with nearby customers and manage orders from your vendor workspace."}
          </p>
        </div>
      </div>
      <Button asChild size="lg" className="relative z-10 w-full sm:w-auto">
        <Link href={(isVendor ? "/vendor" : "/sell") as Route}>
          {isVendor ? "Go to workspace" : "Sell on ChooLink"}
          <ArrowRight size={18} strokeWidth={2} aria-hidden />
        </Link>
      </Button>
    </section>
  );
}
