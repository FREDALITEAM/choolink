import type { CardDto, VendorCardDto } from "./marketplace";

export type FavouriteKind = "meal" | "vendor";

export type FavouriteIdsDto = {
  enabled: boolean;
  mealIds: string[];
  vendorIds: string[];
};

export type FavouriteMealsDto = CardDto[];

export type FavouriteVendorsDto = VendorCardDto[];

export type ShareLinkDto = {
  shortUrl: string;
  text: string;
  title: string;
  imageUrl: string | null;
  whatsappUrl?: string | null;
};

export type ReorderLineDto = {
  mealId: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  unitPriceGhs: string;
  extras: {
    extraId: string;
    optionId: string;
    name: string;
    optionLabel: string | null;
    unitPriceGhs: string;
    quantity: number;
  }[];
  lineTotalGhs: string;
  previousUnitTotalGhs: string;
  deal: { regularUnitPriceGhs: string; endsAt: string | null } | null;
  dealNote: string | null;
  priceChange: "UP" | "DOWN" | null;
  status: "OK" | "SOLD_OUT" | "EXTRA_UNAVAILABLE";
};

export type ReorderCartDto = {
  items: {
    mealId: string;
    quantity: number;
    extras: { extraId: string; optionId: string; quantity: number }[];
  }[];
  fulfilment: "PICKUP" | "DELIVERY";
  deliveryZoneId: string | null;
};

export type ReorderDto = {
  orderCode: string;
  cart: ReorderCartDto | null;
  lines: ReorderLineDto[];
  removed: { mealId: string; name: string; message: string }[];
  changes: string[];
  problems: { code: string; message: string; mealId?: string | null; extraId?: string | null }[];
  itemsSubtotalGhs: string;
  fulfilment: "PICKUP" | "DELIVERY";
  deliveryZoneId: string | null;
  needsDeliveryArea: boolean;
  canCheckout: boolean;
  vendor: { id: string; name: string; slug: string; logoUrl: string | null } | null;
};

export type ShareResolutionDto = {
  kind: "MEAL" | "VENDOR";
  target: { mealId?: string; vendorSlug?: string };
  preview: { title: string; description: string; imageUrl: string | null };
};

export type VendorShareDto = {
  enabled: boolean;
  periodDays: number;
  store: {
    shortUrl: string;
    text: string;
    whatsappUrl?: string | null;
    clicks: number;
  } | null;
  mealClicks: number;
  topMeals: {
    mealId: string;
    name: string;
    shortUrl: string;
    text?: string;
    whatsappUrl?: string | null;
    clicks: number;
  }[];
};
