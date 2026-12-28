import type { VendorRole, VendorStatus } from "./auth";
import type { DeliveryZoneDto, PublicVendorDto } from "./marketplace";
import type { OrderEventDto } from "./marketplace";
import type { OrderSummaryDto } from "./order";
import type { ReliabilityDto } from "./review";

export type ManualStatus = "AUTO" | "OPEN" | "CLOSED";
export type PayoutStatus = "NOT_SET" | "PENDING" | "ACTIVE" | "FAILED";
export type PayoutMethod = "MOBILE_MONEY" | "BANK";

export type VendorRefundPolicyDto = {
  id: string;
  kind: string;
  version: number;
  title: string;
  summary: string;
  body: string;
  publishedAt: string;
};

export type VendorRefundPolicyState = {
  acceptedVersion: number | null;
  acceptedAt: string | null;
  currentVersion: number;
  needsAcceptance: boolean;
};

export type VendorDebtBalanceDto = {
  owedGhs: string;
  owedSince: string | null;
  repayBy: string | null;
  overdue: boolean;
  onHold: boolean;
  holdReason: "LIMIT" | "OVERDUE" | null;
  heldSince: string | null;
  limitGhs: string | null;
  repayDays: number;
  repayInstructions: string | null;
  history: {
    type: "CHARGED" | "TAKEN_FROM_PAYMENT" | "REPAID" | "WAIVED";
    amountGhs: string;
    orderCode: string | null;
    note: string | null;
    at: string;
  }[];
};

// mirrors privateVendorDto() in vendor.service.ts (GET /vendor and the answer of every vendor write)
export type PrivateVendorDto = PublicVendorDto & {
  email: string | null;
  status: VendorStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  verifiedAt: string | null;
  ownerFullName: string;
  ghanaCardLast4: string | null;
  businessRegistrationNumber: string | null;
  manualStatus: ManualStatus;
  acceptingOrders: boolean;
  payout: {
    method: PayoutMethod | null;
    bankCode: string | null;
    bankName: string | null;
    accountLast4: string | null;
    accountName: string | null;
    status: PayoutStatus;
    error: string | null;
    ready: boolean;
    /** A new account waiting for ChooLink's check; payouts keep going to the account above until it is approved. */
    pendingChange?: PendingPayoutChange | null;
  };
  refundPolicy: VendorRefundPolicyState;
  refundPolicyAcceptedVersion: number | null;
  refundPolicyAcceptedAt: string | null;
  debtHold: { since: string; reason: "LIMIT" | "OVERDUE" } | null;
  orderSms?: {
    enabled: boolean;
    blockedByChooLink: boolean;
    blockedReason: string | null;
    blockedAt: string | null;
    platformOff?: boolean;
  };
  deliveryZones: DeliveryZoneDto[];
  createdAt: string;
  updatedAt: string;
};

// mirrors VendorService.payoutBanks() (GET /payout/banks)
export type PayoutBanksDto = {
  mobileMoney: { name: string; code: string }[];
  banks: { name: string; code: string }[];
};

// mirrors readPayout() in vendor.controller.ts
export type PayoutInput = {
  method: PayoutMethod;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
};

// mirrors VendorService.listStaff()
export type StaffDto = {
  id: string;
  userId: string;
  name: string;
  phone: string | null;
  role: VendorRole;
  addedAt: string;
};

// mirrors VendorService.listStaff(): invitations show only a masked phone until the person accepts
export type StaffInviteDto = { id: string; phone: string; invitedAt: string; expiresAt: string };

// mirrors VendorService.listStaff() (GET /vendor/staff, and the answer of POST /vendor/staff and DELETE …/invites/{id})
export type StaffListDto = { members: StaffDto[]; invites: StaffInviteDto[] };

// mirrors VendorService.myInvites() (GET /account/staff-invites)
export type MyStaffInviteDto = {
  id: string;
  vendorName: string;
  vendorSlug: string;
  invitedBy: string | null;
  invitedAt: string;
  expiresAt: string;
};

// mirrors vendorOrderDto() in order.shared.ts (GET /vendor/orders and /vendor/orders/{id}; the list has no timeline)
export type VendorOrderDto = Omit<OrderSummaryDto, "handoverCode" | "timestamps"> & {
  timestamps: OrderSummaryDto["timestamps"] & {
    preparingAt: string | null;
    readyAt: string | null;
    dispatchedAt: string | null;
    rejectedAt: string | null;
    expiredAt: string | null;
  };
  commissionGhs: string;
  vendorEarningsGhs: string;
  handoverLocked: boolean;
  rowVersion: number;
  timeline: OrderEventDto[];
};

// mirrors OrderController.dispatch() (POST /vendor/orders/{id}/dispatch)
export type DispatchResultDto = {
  order: VendorOrderDto;
  /** The full delivery page URL; the API also texts it to the delivery guy. */
  deliveryLink: string;
  deliveryLinkToken: string;
  deliveryLinkExpiresInHours: number;
};

export type AnalyticsPeriod = "today" | "week" | "month" | "last30" | "custom";

export type VendorClosureDto = {
  id: string;
  startsOn: string;
  endsOn: string;
  reason: string | null;
  days?: number;
  isActiveNow?: boolean;
  createdAt?: string;
};

export type VendorInsightsDto = {
  summary: {
    orders: number;
    salesGhs: string;
    averageOrderGhs: string;
    enoughOrdersForPatterns: boolean;
    minOrdersForPatterns: number;
  };
  byHour: { hour: number | string; orders: number }[];
  byWeekday: { day: number | string; orders: number; salesGhs?: string }[];
  busiestHours?: { hour: number | string; orders: number }[];
  busiestDays?: { day: number | string; orders: number }[];
  slowestDays?: { day: number | string; orders: number }[];
  customers: {
    ordered: number;
    repeat: number;
    returning: number;
    new: number;
    repeatRatePercent: number;
    topRepeat: {
      name?: string;
      firstName?: string;
      initial?: string;
      lastInitial?: string;
      orders: number;
    }[];
  };
  neverSold: { id?: string; mealId?: string; name?: string; mealName?: string }[];
  lowStock: {
    id?: string;
    mealId?: string;
    name?: string;
    mealName?: string;
    stockQuantity: number;
  }[];
  period?: { from: string; to: string; label: string };
  notes: string | null;
};

export type VendorPayoutStatus = "PENDING_PAYOUT" | "PAID_OUT" | "PAYOUT_BLOCKED" | "PAYOUT_FAILED";

export type VendorPayoutRefundDeductionDto = {
  orderCode: string;
  refundedGhs: string;
  takenFromPayoutGhs: string;
  at: string;
};

export type VendorPayoutSettlementDto = {
  settlementId: string;
  status: VendorPayoutStatus;
  statusLabel: "Pending payout" | "Paid out" | "Payout blocked" | "Payout failed";
  amountGhs: string;
  salesGhs: string;
  deductionsGhs: string;
  settlementDate: string | null;
  expectedDate: string | null;
  paidOutAt: string | null;
  blockedReason: string | null;
  refundDeductions: VendorPayoutRefundDeductionDto[];
  extraPaystackFeeGhs: string;
  deductionNote: string | null;
};

export type VendorPayoutsDto = {
  source: string;
  updatedAt: string | null;
  isStale: boolean;
  note: string;
  period: { from: string; to: string };
  totals: {
    paidOutGhs: string;
    pendingGhs: string;
    refundDeductionsGhs: string;
    extraPaystackFeesGhs: string;
  };
  waitingForPayout: {
    statusLabel: "Waiting for payout";
    amountGhs: string | null;
    orders: number;
  };
  pending: VendorPayoutSettlementDto[];
  paidOut: VendorPayoutSettlementDto[];
  failed: VendorPayoutSettlementDto[];
};

export type VendorPayoutPlatformTotalsDto = {
  source: string;
  updatedAt: string | null;
  isStale: boolean;
  paidOutToVendorsGhs: string;
  pendingPayoutsToVendorsGhs: string;
  refundDeductionsFromVendorsGhs: string;
};

// mirrors AnalyticsService.vendor() in analytics.service.ts (GET /vendor/analytics)
export type VendorAnalyticsDto = {
  period: { from: string; to: string; label: string };
  orders: { total: number; completed: number; pending: number; rejectedOrCancelled: number };
  money: {
    grossSalesGhs: string;
    standingOrders: number;
    commissionGhs: string;
    refundsGhs: string;
    refundedOrders: number;
    commissionReturnedOnRefundsGhs: string;
    netEarningsGhs: string;
    settledToYourAccountGhs: string;
    recoveredFromPaymentsGhs: string;
    owedToChooLinkNowGhs: string;
    payouts: VendorPayoutPlatformTotalsDto;
    notes: string;
  };

  daily: { day: string; orders: number; grossGhs: string }[];
  bestSellers: {
    mealId: string;
    mealName: string;
    vendorName: string;
    quantity: number;
    orders: number;
    revenueGhs: string;
  }[];
  lowerSellers: { mealId: string; mealName: string; quantity: number }[];
  popularExtras: { name: string; quantity: number }[];
  recentOrders: {
    id: string;
    code: string;
    status: string;
    totalGhs: string;
    fulfilment: string;
    paidAt: string;
  }[];
};

export type VendorReliabilityDto = ReliabilityDto;

// what the apply, profile and hours forms send (readProfile() in vendor.controller.ts)
export type VendorProfileInput = {
  name: string;
  description: string | null;
  phone: string;
  email: string | null;
  region: string;
  town: string;
  area: string;
  landmark: string | null;
  addressLine?: string | null;
  digitalAddress?: string | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  pickupInstructions?: string | null;
  avgPrepMinutes: number;
};

export type ApplyInput = VendorProfileInput & {
  ownerFullName: string;
  ghanaCardNumber: string;
  businessRegistrationNumber: string | null;
  acceptRefundPolicy: true;
  refundPolicyVersion: number;
  payout?: PayoutInput;
};

// what readMeal() in menu.controller.ts accepts
export type MealInput = {
  name: string;
  description: string | null;
  categoryId: string | null;
  priceGhs: string;
  prepMinutes: number | null;
  stockQuantity?: number | null;
  isAvailable?: boolean;
  extras: {
    id?: string;
    name: string;
    maxQuantity?: number;
    isAvailable?: boolean;
    options: {
      id?: string;
      label?: string;
      priceGhs: string;
      isAvailable?: boolean;
    }[];
  }[];
};

export type ZoneInput = {
  name: string;
  description: string | null;
  feeGhs: string;
  minOrderGhs: string;
  isActive?: boolean;
};

// mirrors payout.pendingChange in privateVendorDto() (vendor.service.ts)
export type PendingPayoutChange = {
  method: PayoutMethod;
  bankName: string;
  accountLast4: string;
  accountName: string;
  requestedAt: string;
};
