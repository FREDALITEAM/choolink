// mirrors CardLabel in marketplace.service.ts
export type CardLabel = "TRENDING" | "POPULAR" | "PICKED_BY_CHOOLINK" | "SPONSORED" | "NEW";

// mirrors cardDto() in marketplace.service.ts (every meal card in the marketplace)
export type CardDto = {
  id: string;
  name: string;
  priceGhs: string;
  regularPriceGhs?: string | null;
  deal?: MealDealDto | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  hasExtras: boolean;
  available: boolean;
  soldOut: boolean;
  /** Present when stock tracking is enabled; only exposed at ten portions or fewer. */
  stockLeft?: number | null;
  storeOpen: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  vendor: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    town: string;
    area: string;
    rating: RatingSummaryDto | null;
  };
  label: CardLabel | null;
};

export type MealDealDto = {
  percentOff: number;
  endsAt: string | null;
  portionsLeft: number | null;
};

// mirrors imageDto() in menu.service.ts
export type ImageDto = {
  id: string;
  url: string | null;
  cardUrl: string | null;
  sortOrder: number;
};

// mirrors the items of MarketplaceService.vendors() and the featuredVendors of home() in marketplace.service.ts
export type VendorCardDto = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  coverUrl: string | null;
  town: string;
  area: string;
  isOpen: boolean;
  /** Only in the vendor list. */
  pickupEnabled?: boolean;
  deliveryEnabled?: boolean;
  rating: RatingSummaryDto | null;
  avgPrepMinutes?: number;
  mealCount?: number;
  /** Only in `featuredVendors` on the home response: "Picked by ChooLink" or "Sponsored" style labels. */
  label?: string | null;
};

// mirrors the `timeline` entries in customerOrderDto() and vendorOrderDto() in order.shared.ts
export type OrderEventDto = {
  event: string;
  actor: "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM" | "PAYER" | "RIDER";
  note: string | null;
  at: string;
};

// mirrors extraDto() in menu.service.ts
export type ExtraDto = {
  id: string;
  name: string;
  priceGhs: string;
  hasPriceOptions: boolean;
  options: {
    id: string;
    label: string;
    priceGhs: string;
    isAvailable: boolean;
    sortOrder: number;
  }[];
  maxQuantity: number;
  isAvailable: boolean;
  sortOrder: number;
};

// mirrors zoneDto() in vendor.service.ts
export type DeliveryZoneDto = {
  id: string;
  name: string;
  description: string | null;
  feeGhs: string;
  minOrderGhs: string;
  isActive: boolean;
  sortOrder: number;
};

export type AvailabilityReason =
  "OPEN" | "CLOSED_BY_VENDOR" | "OUTSIDE_HOURS" | "PAUSED" | "NOT_VERIFIED";

import type { HourRangeDto } from "@/lib/format/hours";
import type { RatingSummaryDto } from "./review";

// mirrors mealDto() in menu.service.ts
export type MealDto = {
  id: string;
  vendorId: string;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string | null;
  priceGhs: string;
  regularPriceGhs?: string | null;
  deal?: MealDealDto | null;
  isAvailable: boolean;
  isArchived: boolean;
  /** null means the vendor is not counting portions. */
  stockQuantity?: number | null;
  soldOutBySystem?: boolean;
  /** Customer-facing count, present only when ten or fewer portions remain. */
  stockLeft?: number | null;
  prepMinutes: number | null;
  sortOrder: number;
  images: ImageDto[];
  extras: ExtraDto[];
  createdAt: string;
  updatedAt: string;
};

// mirrors the vendor part of MarketplaceService.meal() in marketplace.service.ts
export type MealVendorDto = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  phone: string;
  location: { region: string; town: string; area: string; landmark: string | null };
  isOpen: boolean;
  canOrder: boolean;
  availability: AvailabilityReason;
  rating: RatingSummaryDto | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  avgPrepMinutes: number;
  hours: HourRangeDto[];
};

// mirrors MarketplaceService.meal() in marketplace.service.ts (GET /marketplace/meals/{id})
export type MealDetailDto = MealDto & {
  available: boolean;
  vendor: MealVendorDto;
  deliveryZones: DeliveryZoneDto[];
};

// mirrors publicVendorDto() in vendor.service.ts
export type PublicVendorDto = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  phone: string;
  logoUrl: string | null;
  coverUrl: string | null;
  location: {
    region: string;
    town: string;
    area: string;
    landmark: string | null;
    addressLine: string | null;
    digitalAddress: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  pickupInstructions: string | null;
  avgPrepMinutes: number;
  isOpen: boolean;
  canOrder: boolean;
  availability: AvailabilityReason;
  closure?: { until: string; reason: string | null } | null;
  rating: RatingSummaryDto | null;
  hours: HourRangeDto[];
};

// mirrors MarketplaceService.storefront() in marketplace.service.ts (GET /marketplace/vendors/{slug})
export type StorefrontDto = {
  vendor: PublicVendorDto;
  deliveryZones: DeliveryZoneDto[];
  menu: { categoryId: string | null; categoryName: string; meals: MealDto[] }[];
};

// mirrors MarketplaceService.categories() in marketplace.service.ts
export type CategoryDto = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  mealCount: number;
};

// mirrors MarketplaceService.home() in marketplace.service.ts (GET /marketplace/home)
export type HomeDto = {
  trending: { source: "ORDERS" | "CURATED"; label: string; items: CardDto[] };
  popular: { label: string; items: CardDto[] };
  featured: { label: string; items: CardDto[] };
  featuredVendors: VendorCardDto[];
  categories: CategoryDto[];
  availableNow: CardDto[];
};

export type MealSort = "recommended" | "popular" | "newest" | "price_asc" | "price_desc";
