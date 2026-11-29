"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { formatGhs } from "@/lib/format/money";
import { useCart, useQuote } from "./hooks";

/** The floating "2 items · GH₵90.00 · View order" bar above the bottom nav on mobile. The total is the server's, never ours. */
export function CartBar() {
  const pathname = usePathname();
  const { count } = useCart();
  const { quote } = useQuote();

  if (count === 0 || pathname === "/cart" || pathname.startsWith("/checkout")) return null;

  return (
    <aside
      aria-label="Your order"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 px-3 pb-2 md:hidden"
    >
      <Link
        href={"/cart" as Route}
        className="pointer-events-auto flex h-12 items-center justify-between gap-3 rounded-xl bg-gold px-4 text-[15px] font-semibold text-navy shadow-raised transition-colors hover:bg-gold-600 focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <span className="flex items-center gap-2 tabular-nums">
          <ShoppingBag size={20} strokeWidth={1.75} aria-hidden />
          {count} {count === 1 ? "item" : "items"}
          {quote ? ` · ${formatGhs(quote.totalGhs)}` : ""}
        </span>
        <span>View order</span>
      </Link>
    </aside>
  );
}
