import type { OrderReviewDto } from "./review";

// mirrors Problem in order/pricing.ts
export type QuoteProblemCode =
  | "STORE_CLOSED"
  | "MEAL_UNAVAILABLE"
  | "EXTRA_UNAVAILABLE"
  | "FULFILMENT_UNAVAILABLE"
  | "MIN_ORDER"
  | "NOT_SELLING"
  | "OWN_STORE"
  | "INSUFFICIENT_STOCK";

export type QuoteProblem = {
  code: QuoteProblemCode;
  message: string;
  mealId?: string;
  extraId?: string;
};

// mirrors quoteDto() in order/pricing.ts (POST /orders/quote)
export type QuoteDto = {
  vendor: { id: string; name: string; slug: string };
  lines: {
    mealId: string;
    mealName: string;
    unitPriceGhs: string;
    extrasUnitGhs: string;
    quantity: number;
    lineTotalGhs: string;
    deal: { regularUnitPriceGhs: string; endsAt: string | null } | null;
    dealNote: string | null;
    extras: {
      extraId: string;
      optionId: string;
      optionLabel: string | null;
      displayName: string;
      name: string;
      unitPriceGhs: string;
      quantity: number;
    }[];
  }[];
  itemsSubtotalGhs: string;
  deliveryFeeGhs: string;
  totalGhs: string;
  deliveryZone: { id: string; name: string } | null;
  canOrder: boolean;
  problems: QuoteProblem[];
};

export type Fulfilment = "PICKUP" | "DELIVERY";

export type OrderStatus =
  | "AWAITING_PAYMENT"
  | "AWAITING_ACCEPTANCE"
  | "ACCEPTED"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "DELIVERY_ATTEMPTED"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type PaymentMode = "SELF" | "PAY_FOR_ME" | "COMMUNITY";

// mirrors lineDto() in order.shared.ts
export type OrderLineDto = {
  mealId: string;
  mealName: string;
  forName: string | null;
  imageUrl: string | null;
  unitPriceGhs: string;
  extrasUnitGhs: string;
  quantity: number;
  lineTotalGhs: string;
  deal: { regularUnitPriceGhs: string } | null;
  extras: {
    extraId: string;
    optionId: string;
    optionLabel: string | null;
    displayName: string;
    name: string;
    unitPriceGhs: string;
    quantity: number;
  }[];
};

// mirrors refundDto() in payment/refund.service.ts
export type RefundDto = {
  id: string;
  orderId: string;
  amountGhs: string;
  reason: string;
  status:
    "PENDING_APPROVAL" | "REQUESTED" | "PROCESSING" | "COMPLETED" | "FAILED" | "NEEDS_ATTENTION";
  dueBy: string;
  overdue: boolean;
  completedAt: string | null;
  createdAt: string;
};

export type PaymentRefundDto = RefundDto & {
  orderCode: string;
};

// mirrors PayForMeService.forOrder() in pay-for-me/payForMe.service.ts
export type PayForMeInfoDto = {
  status: "OPEN" | "PAID" | "EXPIRED" | "CANCELLED";
  url: string | null;
  expiresAt: string;
  openCount: number;
  paidAt: string | null;
  payerName: string | null;
  message: string | null;
};

// mirrors CommunityService.forOrder() (feedDto plus moderationStatus) in community/community.service.ts
export type CommunityInfoDto = {
  id: string;
  displayName: string | null;
  story: string | null;
  status: "OPEN" | "FUNDED" | "EXPIRED" | "CANCELLED" | "CLOSED";
  targetGhs: string;
  fundedGhs: string;
  remainingGhs: string;
  someoneIsPaying: boolean;
  expiresAt: string;
  fundedAt: string | null;
  createdAt: string;
  moderationStatus: "VISIBLE" | "HIDDEN_BY_REPORTS" | "REMOVED";
};

// mirrors customerOrderDto() + baseDto() in order.shared.ts (list items have no timeline)
export type OrderSummaryDto = {
  id: string;
  code: string;
  orderNumber: string | null;
  orderNumberDate: string | null;
  status: OrderStatus;
  paymentStatus: "UNPAID" | "PAID" | "REFUND_PENDING" | "REFUNDED" | "PARTIALLY_REFUNDED";
  paymentMode: PaymentMode;
  fulfilment: Fulfilment;
  vendor: { id: string; name: string };
  groupOrderId: string | null;
  items: OrderLineDto[];
  itemsSubtotalGhs: string;
  deliveryFeeGhs: string;
  totalGhs: string;
  delivery: {
    zone: string | null;
    town: string | null;
    area: string | null;
    landmark: string | null;
    directions: string | null;
    mapUrl: string | null;
    latitude: number | null;
    longitude: number | null;
    deliveryGuyName: string | null;
    deliveryGuyPhone: string | null;
    attempts: number;
    lastAttemptNote: string | null;
  } | null;
  recipientName: string;
  recipientPhone: string;
  customerNote: string | null;
  paymentExpiresAt: string | null;
  acceptBy: string | null;
  timestamps: {
    createdAt: string;
    paidAt: string | null;
    acceptedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
  };
  rejectionKind?: "TIMEOUT" | "VENDOR" | null;
  timedOut?: boolean;
  statusLabel?: "Time up" | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  cancelledBy: string | null;
  cancellationRequest: { requestedAt: string; reason: string | null } | null;
  handoverVerifiedAt: string | null;
  handoverCode: string | null;
};

// mirrors OrderService.getForCustomer() in order.service.ts (GET /orders/{id})
export type OrderDto = OrderSummaryDto & {
  timeline: {
    event: string;
    actor: "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM" | "PAYER" | "RIDER";
    note: string | null;
    at: string;
  }[];
  refunds: RefundDto[];
  payForMe: PayForMeInfoDto | null;
  community: CommunityInfoDto | null;
  review: OrderReviewDto;
};

// mirrors paymentDto() in payment/payment.service.ts
export type PaymentDto = {
  reference: string;
  status: "PENDING" | "PAID" | "FAILED" | "ABANDONED";
  amountGhs: string;
  authorizationUrl: string | null;
  failureReason: string | null;
};

// mirrors OrderService.create() in order.service.ts (POST /orders)
export type CreateOrderResultDto = {
  order: OrderDto;
  payment: PaymentDto | null;
  payForMe: { url: string; expiresAt: string; status: string; shareText: string } | null;
  community: { id: string; displayName: string | null; expiresAt: string; status: string } | null;
};

// mirrors PaymentController.publicStatus() in payment/payment.controller.ts (GET /payments/{reference})
export type PaymentStatusDto = {
  reference: string;
  status: "PENDING" | "PAID" | "FAILED" | "ABANDONED";
  amountGhs: string;
  orderAmountGhs?: string;
  paidAt: string | null;
  payerKind: "CUSTOMER" | "PAY_FOR_ME" | "COMMUNITY";
  refundedAsDuplicate: boolean;
  orderCode: string | null;
  vendorName: string | null;
  orderStatus: OrderStatus | null;
  message: string;
  refunds: PaymentRefundDto[];
};
