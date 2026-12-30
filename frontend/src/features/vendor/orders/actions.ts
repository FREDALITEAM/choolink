import type { OrderStatus } from "@/lib/api/types/order";
import type { VendorOrderDto } from "@/lib/api/types/vendor";

export type ActionKind =
  | "accept"
  | "reject"
  | "preparing"
  | "ready"
  | "dispatch"
  | "redispatch"
  | "attempt-failed"
  | "complete"
  | "delivered"
  | "cancel";

export function isAcceptanceOverdue(
  order: Pick<VendorOrderDto, "status" | "timedOut" | "acceptBy">,
  nowMs: number,
): boolean {
  return (
    order.status === "AWAITING_ACCEPTANCE" &&
    (order.timedOut === true ||
      (order.acceptBy !== null && Date.parse(order.acceptBy) <= nowMs))
  );
}

/**
 * What the vendor can do next, mirroring TRANSITIONS in the backend's order.shared.ts. The API still decides: every
 * action refreshes the order afterwards, and a refused action shows the API's reason.
 * The first entry is the main (gold) action.
 */
export function vendorActions(order: VendorOrderDto): ActionKind[] {
  const delivery = order.fulfilment === "DELIVERY";
  const byStatus: Partial<Record<OrderStatus, ActionKind[]>> = {
    AWAITING_ACCEPTANCE: ["accept", "reject"],
    ACCEPTED: ["preparing", "ready", "cancel"],
    PREPARING: ["ready", "cancel"],
    READY: delivery ? ["dispatch", "cancel"] : ["complete", "cancel"],
    OUT_FOR_DELIVERY: ["delivered", "attempt-failed"],
    DELIVERY_ATTEMPTED: ["redispatch", "delivered"],
  };
  return byStatus[order.status] ?? [];
}

export const ACTION_LABEL: Record<ActionKind, string> = {
  accept: "Accept order",
  reject: "Reject",
  preparing: "Start preparing",
  ready: "Mark ready",
  dispatch: "Send out for delivery",
  redispatch: "Send out again",
  "attempt-failed": "Couldn't deliver",
  complete: "Collect order",
  delivered: "Mark delivered",
  cancel: "Cancel order",
};

export const ACTION_PENDING: Partial<Record<ActionKind, string>> = {
  accept: "Accepting…",
  preparing: "Updating…",
  ready: "Updating…",
  redispatch: "Updating…",
};

export const ACTION_DONE: Partial<Record<ActionKind, string>> = {
  accept: "Order accepted. The customer has been told.",
  preparing: "Marked as preparing.",
  ready: "Marked ready. The customer has been told.",
  redispatch: "Out for delivery again.",
};

export const REJECT_REASONS = [
  "We've run out of this meal",
  "We're too busy right now",
  "We're closing soon",
  "We can't deliver to this area",
];

export const CANCEL_REASONS = [
  "We ran out of an ingredient",
  "Kitchen problem",
  "No delivery guy available",
  "Customer asked us to cancel",
];

export const ATTEMPT_REASONS = [
  "Customer didn't answer the phone",
  "Couldn't find the address",
  "Nobody at the address",
];

/** The headline on a board card and the order page. */
export const VENDOR_STATUS_TEXT: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: "Waiting for payment",
  AWAITING_ACCEPTANCE: "New, waiting for you",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  READY: "Ready",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERY_ATTEMPTED: "Delivery attempt failed",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export const ACTIVE_GROUPS: { status: OrderStatus[]; title: string }[] = [
  { status: ["ACCEPTED"], title: "Accepted" },
  { status: ["PREPARING"], title: "Preparing" },
  { status: ["READY"], title: "Ready" },
  { status: ["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"], title: "Out for delivery" },
];
