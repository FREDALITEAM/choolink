import type { Fulfilment, OrderStatus } from "./order";
import type { OrderSummaryDto } from "./order";
import type { StorefrontDto } from "./marketplace";

export type GroupOrderStatus = "OPEN" | "PLACED" | "CANCELLED" | "EXPIRED";

export type GroupOrderListDto = {
  id: string;
  code: string;
  title: string;
  status: GroupOrderStatus;
  isHost: boolean;
  vendor: { id: string; name: string; slug: string };
  fulfilment: Fulfilment;
  closesAt: string;
  people: number;
  orderId: string | null;
  awaitingPayment: boolean;
  order: {
    code: string;
    status: OrderStatus;
    paymentStatus: OrderSummaryDto["paymentStatus"];
  } | null;
  createdAt: string;
};

export type GroupOrderPreviewDto = {
  code: string;
  title: string;
  status: GroupOrderStatus;
  hostName: string;
  vendor: { id: string; name: string; slug: string; logoUrl: string | null };
  fulfilment: Fulfilment;
  deliveryZone: { name: string; feeGhs: string } | null;
  closesAt: string;
  people: number;
  maxPeople: number;
  canJoin: boolean;
  reason: string | null;
};

export type GroupOrderItemDto = {
  id: string;
  mealId: string | null;
  mealName: string;
  quantity: number;
  unitPriceGhs: string | null;
  extrasUnitGhs: string | null;
  lineTotalGhs: string | null;
  deal: { regularUnitPriceGhs: string } | null;
  extras: {
    name: string;
    displayName: string;
    optionLabel: string | null;
    quantity: number;
    unitPriceGhs: string;
  }[];
  unavailable: boolean;
  note: string | null;
};

export type GroupOrderMemberDto = {
  userId: string;
  name: string;
  isHost: boolean;
  isYou: boolean;
  joinedAt: string;
  items: GroupOrderItemDto[];
  itemsTotalGhs: string;
  deliveryShareGhs: string;
  totalGhs: string;
};

export type GroupOrderDto = {
  id: string;
  code: string;
  title: string;
  status: GroupOrderStatus;
  fulfilment: Fulfilment;
  closesAt: string;
  placedAt: string | null;
  createdAt: string;
  isHost: boolean;
  hostName: string | null;
  vendor: { id: string; name: string; slug: string };
  deliveryZone: { id: string; name: string; feeGhs: string } | null;
  share: { url: string; text: string; whatsappUrl: string } | null;
  open: boolean;
  order: {
    id: string;
    code: string;
    status: OrderStatus;
    paymentStatus: string;
  } | null;
  members: GroupOrderMemberDto[];
  totals: {
    itemsSubtotalGhs: string;
    deliveryFeeGhs: string;
    totalGhs: string;
    serviceFeeGhs?: string;
    payableTotalGhs?: string;
  };
  canPlace: boolean;
  placeBlockers: string[];
};

export type GroupOrderStartBody = {
  vendorId: string;
  title: string;
  fulfilment: Fulfilment;
  deliveryZoneId?: string;
  closesInMinutes: number;
};

export type GroupOrderCartItem = {
  mealId: string;
  quantity: number;
  extras: { extraId: string; optionId?: string; quantity: number }[];
};

export type GroupOrderMenuDto = StorefrontDto;
