export type Tone = "success" | "warning" | "danger" | "info" | "neutral";
export type StatusInfo = { label: string; tone: Tone };

const s = (label: string, tone: Tone): StatusInfo => ({ label, tone });

// Every table below mirrors a CHECK constraint in the backend's InitialSchema migration.
// The keys of each table are exactly the values the API can send.

// orders.status
const order = {
  AWAITING_PAYMENT: s("Awaiting payment", "warning"),
  AWAITING_ACCEPTANCE: s("Waiting for vendor", "warning"),
  ACCEPTED: s("Accepted", "info"),
  PREPARING: s("Preparing", "info"),
  READY: s("Ready", "success"),
  OUT_FOR_DELIVERY: s("On the way", "info"),
  DELIVERY_ATTEMPTED: s("Delivery attempted", "warning"),
  COMPLETED: s("Completed", "success"),
  REJECTED: s("Rejected", "danger"),
  CANCELLED: s("Cancelled", "danger"),
  EXPIRED: s("Expired", "neutral"),
} as const;

// orders.payment_status
const orderPayment = {
  UNPAID: s("Unpaid", "warning"),
  PAID: s("Paid", "success"),
  REFUND_PENDING: s("Refund pending", "warning"),
  REFUNDED: s("Refunded", "neutral"),
  PARTIALLY_REFUNDED: s("Partly refunded", "neutral"),
} as const;

// payments.status
const payment = {
  PENDING: s("Pending", "warning"),
  PAID: s("Paid", "success"),
  FAILED: s("Failed", "danger"),
  ABANDONED: s("Abandoned", "neutral"),
} as const;

// refunds.status
const refund = {
  PENDING_APPROVAL: s("Pending approval", "warning"),
  REQUESTED: s("Refund requested", "warning"),
  PROCESSING: s("Refund processing", "info"),
  COMPLETED: s("Refunded", "success"),
  FAILED: s("Refund failed", "danger"),
  NEEDS_ATTENTION: s("Needs attention", "danger"),
} as const;

// vendors.status
const vendor = {
  PENDING_REVIEW: s("Under review", "warning"),
  CHANGES_REQUESTED: s("Changes requested", "warning"),
  VERIFIED: s("Verified", "success"),
  REJECTED: s("Rejected", "danger"),
  SUSPENDED: s("Suspended", "danger"),
} as const;

// vendors.payout_status
const payout = {
  NOT_SET: s("Not set up", "neutral"),
  PENDING: s("Setting up", "warning"),
  ACTIVE: s("Active", "success"),
  FAILED: s("Failed", "danger"),
} as const;

// vendors.manual_status (the store's open/closed switch)
const storeMode = {
  AUTO: s("Follows opening hours", "neutral"),
  OPEN: s("Open", "success"),
  CLOSED: s("Closed", "danger"),
} as const;

// payment_requests.status (Pay for Me)
const payForMe = {
  OPEN: s("Waiting for payment", "info"),
  PAID: s("Paid", "success"),
  EXPIRED: s("Expired", "neutral"),
  CANCELLED: s("Cancelled", "neutral"),
} as const;

// community_requests.status
const community = {
  OPEN: s("Open", "info"),
  FUNDED: s("Covered", "success"),
  EXPIRED: s("Expired", "neutral"),
  CANCELLED: s("Cancelled", "neutral"),
  CLOSED: s("Closed", "neutral"),
} as const;

// community_requests.moderation_status
const moderation = {
  VISIBLE: s("Visible", "success"),
  HIDDEN_BY_REPORTS: s("Hidden after reports", "warning"),
  REMOVED: s("Removed", "danger"),
} as const;

// contributions.status
const contribution = {
  PENDING: s("Pending", "warning"),
  PAID: s("Paid", "success"),
  FAILED: s("Failed", "danger"),
  REFUNDED: s("Refunded", "neutral"),
} as const;

// community_reports.status
const report = {
  OPEN: s("Open", "warning"),
  DISMISSED: s("Dismissed", "neutral"),
  ACTIONED: s("Actioned", "success"),
} as const;

// users.status
const user = {
  PENDING_VERIFICATION: s("Phone not confirmed", "warning"),
  PENDING_ACTIVATION: s("Invitation sent", "warning"),
  ACTIVE: s("Active", "success"),
  DEACTIVATED: s("Deactivated", "danger"),
} as const;

export const STATUS_TABLES = {
  order,
  orderPayment,
  payment,
  refund,
  vendor,
  payout,
  storeMode,
  payForMe,
  community,
  moderation,
  contribution,
  report,
  user,
} as const;

export type StatusKind = keyof typeof STATUS_TABLES;

function humanise(value: string): string {
  const text = value.toLowerCase().replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Label and tone for a backend status value. An unknown value still shows readable text rather than nothing. */
export function statusInfo(kind: StatusKind, value: string): StatusInfo {
  const table: Record<string, StatusInfo> = STATUS_TABLES[kind];
  return table[value] ?? s(humanise(value), "neutral");
}
