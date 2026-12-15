import type { CommunityRequestDto } from "./community";
import type { RefundDto } from "./order";
import type {
  PayoutStatus,
  PrivateVendorDto,
  VendorOrderDto,
  VendorPayoutPlatformTotalsDto,
} from "./vendor";
import type { VendorStatus } from "./auth";
import type {
  AdminReviewDto,
  AdminVendorReliabilityDetailDto,
  AdminVendorReliabilityDto,
} from "./review";

export type {
  AdminReviewDto,
  AdminVendorReliabilityDetailDto,
  AdminVendorReliabilityDto,
};

// mirrors userDto() in admin.service.ts
export type AdminUserDto = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  status: "PENDING_VERIFICATION" | "PENDING_ACTIVATION" | "ACTIVE" | "DEACTIVATED";
  phoneVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  paidOrders: number;
  roles: string[];
  vendors: { vendorId: string; role: "OWNER" | "STAFF" }[];
  statusReason: string | null;
};

// mirrors AdminStaffService.roles()
export type RoleDto = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  permissions: string[];
};

// mirrors AdminStaffService.permissions()
export type PermissionDto = {
  code: string;
  name: string;
  group: string;
  groupLabel: string;
  groupOrder: number;
};

// mirrors the items of AdminVendorService.list()
export type AdminVendorListItem = {
  id: string;
  name: string;
  slug: string;
  phone: string;
  town: string;
  area: string;
  status: VendorStatus;
  payoutStatus: PayoutStatus;
  logoUrl: string | null;
  meals: number;
  paidOrders: number;
  /** This vendor's own rate in percent (8 = 8%), or null for the platform rate. */
  commissionRatePercent: number | null;
  createdAt: string;
  verifiedAt: string | null;
  isTestVendor: boolean;
};

// mirrors AdminVendorService.get()
export type AdminVendorDto = Omit<PrivateVendorDto, "refundPolicy"> & {
  commissionRatePercentOverride: number | null;
  subaccountCode: string | null;
  refundPolicyAcceptedVersion: number | null;
  refundPolicyAcceptedAt: string | null;
  isTestVendor: boolean;
  members: {
    role: "OWNER" | "STAFF";
    userId: string;
    firstName: string;
    lastName: string;
    phone: string | null;
  }[];
};

// mirrors AdminVendorService.review()
export type VendorDecisionDto = {
  vendor: AdminVendorDto;
  payout: { status: string; error: string | null } | null;
};

// mirrors OrderService.listForAdmin() items (vendor view plus the customer id)
export type AdminOrderListItem = VendorOrderDto & { customerUserId: string | null };

// mirrors OrderService.getForAdmin()
export type AdminOrderDto = VendorOrderDto & {
  customerUserId: string | null;
  commissionRatePercent: number;
  handoverAttempts: number;
  handoverMethod: string | null;
  // raw rows from the payments table (snake_case, amounts in pesewas)
  payments: {
    reference: string;
    status: string;
    payer_kind: string;
    payer_name: string | null;
    amount_pesewas: number;
    is_duplicate: boolean;
    needs_review: boolean;
    paid_at: string | null;
    created_at: string;
  }[];
  refunds: AdminRefundDto[];
};

// mirrors adminPaymentDto() in payment.service.ts
export type AdminPaymentDto = {
  id: string;
  reference: string;
  status: "PENDING" | "PAID" | "FAILED" | "ABANDONED";
  amountGhs: string;
  orderAmountGhs?: string;
  channel: string | null;
  paidAt: string | null;
  createdAt: string;
  failureReason: string | null;
  orderId: string;
  orderCode: string | null;
  vendorName: string | null;
  payerKind: "CUSTOMER" | "PAY_FOR_ME" | "COMMUNITY";
  payerName: string | null;
  payerPhone: string | null;
  payerEmail: string | null;
  commissionGhs: string;
  recoveryGhs: string;
  vendorShareGhs: string;
  feesGhs: string | null;
  subaccountCode: string | null;
  isDuplicate: boolean;
  needsReview: boolean;
  reviewNote: string | null;
};

// mirrors refundDto() in refund.service.ts (the admin list adds the order code and payment reference)
export type AdminRefundDto = RefundDto & {
  initiatedBy: string;
  orderCode: string | null;
  paymentReference: string | null;
  vendorName: string | null;
  approvedAt: string | null;
  approvedByUserId: string | null;
  attempts: number;
  lastError: string | null;
};

export type AdminRefundSummaryDto = {
  pendingApproval: number;
  needsAttention: number;
  inProgress: number;
  overdue: number;
  dueSoon: number;
  attentionTotal: number;
  openAmountGhs: string;
  oldestOpenAt: string | null;
  workingDays: number;
  requiresApproval: boolean;
};

export type AdminRefundDetailDto = AdminRefundDto & {
  payment: {
    reference: string;
    amountGhs: string;
    orderAmountGhs?: string;
    channel: string | null;
    paidAt: string | null;
    payer: {
      kind: string;
      name: string | null;
      phone: string | null;
      email: string | null;
    };
  };
  orderStatus: string;
  paymentMode: string;
  approvedByName: string | null;
  canApprove: boolean;
  canRetry: boolean;
  canRecordManual: boolean;
};

export type AdminVendorRefundPolicyDto = {
  id: string;
  kind: string;
  version: number;
  title: string;
  summary: string;
  body: string;
  publishedAt: string;
  acceptances: number;
  publishedByName: string | null;
};

export type AdminVendorRefundPoliciesDto = {
  items: AdminVendorRefundPolicyDto[];
  vendorsYetToAcceptCurrent: number;
};

export type AdminPayoutBlockedDto = {
  settlementId: string;
  vendorId: string;
  vendorName: string;
  isTestVendor: boolean;
  status: "pending" | "failed";
  amountGhs: string;
  deductionsGhs: string;
  settlementDate: string | null;
  expectedDate: string | null;
  blockedReason: string | null;
  subaccountActive: boolean;
  subaccountVerified: boolean;
};

export type AdminPayoutsDto = {
  source: string;
  updatedAt: string | null;
  isStale: boolean;
  lastError: string | null;
  blocked: AdminPayoutBlockedDto[];
  pending: AdminPayoutBlockedDto[];
  refundsAwaitingPaystackFigures: {
    refundId: string;
    orderCode: string;
    vendorName: string;
    amountGhs: string;
    completedAt: string;
  }[];
};

export type AdminVendorBalanceItemDto = {
  vendorId: string;
  vendorName: string;
  vendorStatus: VendorStatus;
  vendorPhone: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  owedGhs: string;
  owedSince: string | null;
  repayBy: string | null;
  overdue: boolean;
  onHold: boolean;
  holdReason: "LIMIT" | "OVERDUE" | null;
  heldSince: string | null;
  lastRemindedAt: string | null;
  lastReducedAt: string | null;
};

// mirrors AdminVendorService.balances()
export type AdminVendorBalancesDto = {
  totalOwedGhs: string;
  limitGhs: string | null;
  repayDays: number;
  items: AdminVendorBalanceItemDto[];
};

// mirrors feedDto(r, true) in community.service.ts
export type AdminCommunityDto = CommunityRequestDto & {
  orderId: string;
  requesterUserId: string;
  moderationStatus: "VISIBLE" | "HIDDEN_BY_REPORTS" | "REMOVED";
  reportCount: number;
  moderationNote: string | null;
};

// mirrors CommunityService.adminDetail()
export type AdminCommunityDetailDto = AdminCommunityDto & {
  reports: {
    id: string;
    reason: string;
    details: string | null;
    status: string;
    createdAt: string;
    reporter: string;
  }[];
  contributions: {
    id: string;
    displayName: string | null;
    isAnonymous: boolean;
    amountGhs: string;
    status: string;
    paidAt: string | null;
    userId: string | null;
    reference: string;
  }[];
};

// mirrors CommunityService.openReports() items
export type CommunityReportDto = {
  id: string;
  communityRequestId: string;
  reason: string;
  details: string | null;
  createdAt: string;
  displayName: string | null;
  reportCount: number;
  moderationStatus: string;
};

// mirrors CatalogService.categories()
export type AdminCategoryDto = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  meals: number;
};

// mirrors CatalogService.promotions()
export type PromotionDto = {
  id: string;
  kind: "FEATURED_MEAL" | "FEATURED_VENDOR";
  label: "PICKED_BY_CHOOLINK" | "SPONSORED";
  startsAt: string;
  endsAt: string | null;
  sortOrder: number;
  isActive: boolean;
  mealId: string | null;
  mealName: string | null;
  vendorId: string | null;
  vendorName: string | null;
  live: boolean;
};

// mirrors PlatformSettingService.list()
export type SettingDto = {
  key: string;
  value: number | boolean | string | null;
  default: number | boolean | string | null;
  isDefault: boolean;
  /** "percent": 10 = 10%; "ghs": an amount in cedis. Both allow up to 2 decimals. */
  type: "int" | "percent" | "ghs" | "bool" | "text" | "choice";
  description: string;
  label?: string | null;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
};

// mirrors NotificationService.health()
export type PushHealthDto = {
  push: Record<string, unknown> & { last24h: Record<string, number> };
  sms: {
    provider: string;
    last24h: Record<string, number>;
    recentFailures: Record<string, unknown>[];
  };
};

// mirrors AuditService.list() items and get()
export type AuditEntryDto = {
  id: string;
  actorType: string;
  actorUserId: string | null;
  actorName: string | null;
  vendorId: string | null;
  category: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string | null;
  ipAddress: string | null;
  createdAt: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  userAgent?: string | null;
  requestId?: string | null;
};

// mirrors AnalyticsService.platform() (GET /admin/analytics)
export type PlatformAnalyticsDto = {
  period: { from: string; to: string; label: string };
  people: {
    customers: number;
    newCustomers: number;
    vendors: number;
    sellingVendors: number;
    vendorsWithOrders: number;
    pendingApplications: number;
  };
  orders: {
    total: number;
    completed: number;
    pending: number;
    rejectedOrCancelled: number;
    paidToday: number;
    paidThisWeek: number;
    paidThisMonth: number;
  };
  money: {
    customerPaymentsGhs: string;
    grossTransactionValueGhs: string;
    refundsGhs: string;
    notStandingGhs: string;
    notStandingOrders: number;
    vendorShareAllocatedGhs: string;
    duplicatePaymentsRefundedGhs: string;
    commissionGhs: string;
    commissionReversedGhs: string;
    paystackFeesGhs: string;
    platformRevenueGhs: string;
    settledToVendorsGhs: string;
    payouts: VendorPayoutPlatformTotalsDto;
    owedByVendorsGhs: string;
    notes: string;
  };
  topVendors: {
    vendorId: string;
    vendorName: string;
    paidOrders: number;
    completedOrders: number;
    grossSalesGhs: string;
    commissionGhs: string;
  }[];
  topMeals: {
    mealId: string;
    mealName: string;
    vendorName: string;
    quantity: number;
    orders: number;
    revenueGhs: string;
  }[];
  popularCategories: { name: string; quantity: number }[];
  newVendors: { id: string; name: string; status: string; town: string; created_at: string }[];
  lowAvailabilityVendors: { id: string; name: string; sold_out: number; meals: number }[];
  recentActivity: {
    action: string;
    summary: string | null;
    entity_type: string | null;
    entity_id: string | null;
    created_at: string;
    actor: string | null;
  }[];
};
