import type { CardDto, MealDto, PublicVendorDto } from "@/lib/api/types/marketplace";

/** A storefront menu item as the card the rest of the marketplace uses. `available` mirrors the API's own rule. */
export function mealToCard(
  meal: MealDto,
  vendor: Pick<
    PublicVendorDto,
    "id" | "name" | "slug" | "logoUrl" | "rating" | "canOrder" | "pickupEnabled" | "deliveryEnabled"
  > & {
    location: { town: string; area: string };
  },
): CardDto {
  return {
    id: meal.id,
    name: meal.name,
    priceGhs: meal.priceGhs,
    regularPriceGhs: meal.regularPriceGhs,
    deal: meal.deal,
    imageUrl: meal.images[0]?.cardUrl ?? meal.images[0]?.url ?? null,
    categoryId: meal.categoryId,
    categoryName: meal.categoryName,
    hasExtras: meal.extras.some(
      (extra) => extra.isAvailable && extra.options.some((option) => option.isAvailable),
    ),
    available: meal.isAvailable && vendor.canOrder,
    soldOut: !meal.isAvailable,
    stockLeft: meal.stockLeft,
    storeOpen: vendor.canOrder,
    pickupEnabled: vendor.pickupEnabled,
    deliveryEnabled: vendor.deliveryEnabled,
    vendor: {
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug,
      logoUrl: vendor.logoUrl,
      town: vendor.location.town,
      area: vendor.location.area,
      rating: vendor.rating,
    },
    label: null,
  };
}
