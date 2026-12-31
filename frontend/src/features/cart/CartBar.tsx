"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { formatGhs } from "@/lib/format/money";
import { CART_LANDED_EVENT } from "@/lib/pwa/cartFlight";
import { cn } from "@/lib/utils";
import { useCart, useQuote } from "./hooks";

/** The floating "2 items · GH₵90.00 · View order" bar above the bottom nav on mobile. The total is the server's, never ours. */
export function CartBar() {
  const pathname = usePathname();
  const { count } = useCart();
  const { quote } = useQuote();
  const [popping, setPopping] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onLanded = () => {
      setPopping(true);
      clearTimeout(timer);
      timer = setTimeout(() => setPopping(false), 400);
    };
    window.addEventListener(CART_LANDED_EVENT, onLanded);
    return () => {
      window.removeEventListener(CART_LANDED_EVENT, onLanded);
      clearTimeout(timer);
    };
  }, []);

  if (count === 0 || pathname === "/cart" || pathname.startsWith("/checkout")) return null;

  return (
    <aside
      aria-label="Your order"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--mobile-viewport-bottom-offset,0px))] z-20 px-3 pb-2 md:hidden"
    >
      <Link
        href={"/cart" as Route}
        data-cart-target="mobile"
        className={cn(
          "no-callout pointer-events-auto flex h-12 items-center justify-between gap-3 rounded-xl bg-gold px-4 text-[15px] font-semibold text-brand-navy-deep shadow-raised transition-[background-color,transform] hover:bg-gold-600 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 focus-visible:outline-none",
          popping && "animate-cart-pop",
        )}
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
