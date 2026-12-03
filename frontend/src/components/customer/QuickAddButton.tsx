"use client";

import { Plus } from "lucide-react";
import { useAddToCart, useIsOwnStore } from "@/features/cart/hooks";
import type { CardDto } from "@/lib/api/types/marketplace";

/**
 * The "+" on a meal card for meals with no choices to make. The only part of a card that runs in the browser, so grids
 * of cards stay server-rendered and cheap to hydrate.
 */
export function QuickAddButton({
  meal,
  onAdd,
}: {
  meal: CardDto;
  onAdd?: (meal: CardDto) => void;
}) {
  const addToCart = useAddToCart();
  // no "+" on your own store's meals; the meal page says why
  const ownStore = useIsOwnStore(meal.vendor.id);
  if (ownStore) return null;
  function add() {
    if (onAdd) return onAdd(meal);
    addToCart(
      {
        id: meal.vendor.id,
        name: meal.vendor.name,
        slug: meal.vendor.slug,
        pickupEnabled: meal.pickupEnabled,
        deliveryEnabled: meal.deliveryEnabled,
      },
      {
        mealId: meal.id,
        name: meal.name,
        imageUrl: meal.imageUrl,
        unitPriceGhs: meal.priceGhs,
        quantity: 1,
        extras: [],
      },
    );
  }
  return (
    <button
      type="button"
      onClick={add}
      aria-label={`Add ${meal.name} to your order`}
      className="relative z-10 flex size-11 shrink-0 items-center justify-center rounded-full bg-gold text-navy shadow-card transition-[background-color,transform] hover:bg-gold-600 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95"
    >
      <Plus size={22} strokeWidth={2} aria-hidden />
    </button>
  );
}
