"use client";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { toast } from "@/lib/toast";
import { useCartStore } from "./store";

/** "Start a new order from X? Your current order from Y will be cleared." Mounted once in the customer shell. */
export function CartConflictDialog() {
  const pending = useCartStore((s) => s.pending);
  const currentVendor = useCartStore((s) => s.vendorName);

  return (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) useCartStore.getState().dismissPending();
      }}
      title={`Start a new order from ${pending?.vendor.name ?? "this vendor"}?`}
      description={`Your current order from ${currentVendor ?? "another vendor"} will be cleared. An order can only include meals from one vendor.`}
      confirmLabel="Start new order"
      onConfirm={() => {
        const name = pending?.line.name;
        useCartStore.getState().confirmPending();
        if (name) toast.success(`${name} added to your new order.`);
      }}
    />
  );
}
