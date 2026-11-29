"use client";

import { ShoppingBag } from "lucide-react";
import { useCart } from "./hooks";
import { useCartStore } from "./store";

/** Desktop header button; it opens the cart drawer. On mobile the floating bar and /cart do this job. */
export function CartButton() {
  const { count } = useCart();

  return (
    <button
      type="button"
      onClick={() => useCartStore.getState().setDrawerOpen(true)}
      aria-label={
        count > 0 ? `Your order, ${count} ${count === 1 ? "item" : "items"}` : "Your order"
      }
      className="relative hidden size-11 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:inline-flex"
    >
      <ShoppingBag size={24} strokeWidth={1.75} aria-hidden />
      {count > 0 ? (
        <span
          aria-hidden
          className="absolute top-1 right-0.5 flex min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px] leading-5 font-bold text-navy tabular-nums"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
