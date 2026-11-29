"use client";

import { Sheet } from "@/components/ui/Sheet";
import { CartView } from "./CartView";
import { useCartStore } from "./store";

/** The cart as a right-hand drawer on desktop. The quote is requested each time it opens. */
export function CartDrawer() {
  const open = useCartStore((s) => s.drawerOpen);
  const setOpen = useCartStore((s) => s.setDrawerOpen);

  return (
    <Sheet open={open} onOpenChange={setOpen} title="Your order">
      {open ? <CartView onNavigate={() => setOpen(false)} /> : null}
    </Sheet>
  );
}
