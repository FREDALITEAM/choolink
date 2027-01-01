"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useMe } from "@/features/auth/hooks";
import { useCart } from "@/features/cart/hooks";
import type { OrderStatus } from "@/lib/api/types/order";
import { cn } from "@/lib/utils";
import { isActive, useOrders } from "./hooks";

const STATUS_LABEL: Partial<Record<OrderStatus, string>> = {
  AWAITING_ACCEPTANCE: "Waiting for kitchen",
  ACCEPTED: "Order accepted",
  PREPARING: "Kitchen is preparing",
  READY: "Ready for pickup",
  OUT_FOR_DELIVERY: "Rider is on the way",
  DELIVERY_ATTEMPTED: "Delivery needs attention",
};

/**
 * Floating live tracker pill for signed-in customers with a paid active order (like Uber Eats / WhatsApp live bars),
 * kept out of the way on /orders, /cart and /checkout.
 */
export function ActiveOrderPill() {
  const pathname = usePathname();
  const me = useMe();
  const { count } = useCart();

  const hiddenRoute =
    pathname.startsWith("/orders") ||
    pathname === "/cart" ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/register");

  const orders = useOrders(true, 1, Boolean(me.data) && !hiddenRoute, 30_000);
  if (!me.data || hiddenRoute) return null;

  const activeOrder = (orders.data?.data ?? []).find(
    (order) => order.paymentStatus === "PAID" && isActive(order.status),
  );
  if (!activeOrder) return null;

  const label = STATUS_LABEL[activeOrder.status] ?? "Order in progress";
  const number = activeOrder.orderNumber ? `#${activeOrder.orderNumber}` : activeOrder.code;
  const urgent = activeOrder.status === "READY" || activeOrder.status === "OUT_FOR_DELIVERY";

  return (
    <aside
      aria-label="Active order status"
      className={cn(
        "pointer-events-none fixed inset-x-0 z-20 px-3 md:inset-x-auto md:bottom-6 md:left-6 md:px-0",
        count > 0
          ? "bottom-[calc(7.65rem+env(safe-area-inset-bottom)+var(--mobile-viewport-bottom-offset,0px))]"
          : "bottom-[calc(4.25rem+env(safe-area-inset-bottom)+var(--mobile-viewport-bottom-offset,0px))]",
      )}
    >
      <Link
        href={`/orders/${activeOrder.id}` as Route}
        className="no-callout pointer-events-auto mx-auto flex h-11 max-w-lg items-center justify-between gap-3 rounded-full border border-white/15 bg-brand-navy px-3.5 text-[13px] font-semibold text-white shadow-raised transition-transform hover:bg-brand-navy-mid active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:mx-0 md:max-w-sm"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex size-2.5 shrink-0" aria-hidden>
            <span
              className={cn(
                "absolute inset-0 animate-ping rounded-full opacity-75",
                urgent ? "bg-success" : "bg-gold",
              )}
            />
            <span
              className={cn(
                "relative size-2.5 rounded-full",
                urgent ? "bg-success" : "bg-gold",
              )}
            />
          </span>
          <span className="truncate font-bold">{label}</span>
          <span className="shrink-0 text-white/75 tabular-nums">
            · {activeOrder.vendor.name} ({number})
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-gold">
          Track
          <ChevronRight size={15} strokeWidth={2.25} aria-hidden />
        </span>
      </Link>
    </aside>
  );
}
