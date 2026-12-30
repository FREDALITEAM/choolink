"use client";

import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { CART_LANDED_EVENT } from "@/lib/pwa/cartFlight";
import { cn } from "@/lib/utils";
import { useCart } from "./hooks";
import { useCartStore } from "./store";

/** Desktop header button; it opens the cart drawer. On mobile the floating bar and /cart do this job. */
export function CartButton() {
  const { count } = useCart();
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

  return (
    <button
      type="button"
      data-cart-target="desktop"
      onClick={() => useCartStore.getState().setDrawerOpen(true)}
      aria-label={
        count > 0 ? `Your order, ${count} ${count === 1 ? "item" : "items"}` : "Your order"
      }
      className={cn(
        "relative hidden size-11 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:inline-flex",
        popping && "animate-cart-pop",
      )}
    >
      <ShoppingBag size={24} strokeWidth={1.75} aria-hidden />
      {count > 0 ? (
        <span
          aria-hidden
          className="absolute top-1 right-0.5 flex min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px] leading-5 font-bold text-brand-navy-deep tabular-nums"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
