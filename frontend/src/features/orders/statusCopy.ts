import type { OrderDto, RefundDto } from "@/lib/api/types/order";
import { formatGhs } from "@/lib/format/money";
import { formatLongDate } from "@/lib/format/dates";

export function refundPromise(refunds: RefundDto[]): string {
  const refund = refunds.find((item) => item.status !== "COMPLETED") ?? refunds.at(-1);
  if (!refund) return "ChooLink will refund you to the account you paid with.";
  if (refund.status === "COMPLETED")
    return `${formatGhs(refund.amountGhs)} has been refunded to the account you paid with.`;
  const dueBy = formatLongDate(refund.dueBy);
  return `${formatGhs(refund.amountGhs)} will be refunded to the account you paid with by ${dueBy}.`;
}

/** The headline and one supporting sentence for each order status, true to what the API says has happened. */
export function statusCopy(order: OrderDto): { title: string; body: string } {
  const pickup = order.fulfilment === "PICKUP";
  const coveredBySomeone = order.paymentMode !== "SELF" && order.paymentStatus === "PAID";
  switch (order.status) {
    case "AWAITING_PAYMENT":
      if (order.paymentMode === "PAY_FOR_ME") {
        return {
          title: "Waiting for your payer",
          body: "Share your YƐ Mi CHOO…! link. The order goes to the vendor as soon as it is paid.",
        };
      }
      if (order.paymentMode === "COMMUNITY") {
        return {
          title: "Waiting for the community",
          body: "Your request is public. The order goes to the vendor as soon as someone covers it.",
        };
      }
      return {
        title: "Waiting for your payment",
        body: "Finish paying with Paystack to send the order to the vendor.",
      };
    case "AWAITING_ACCEPTANCE":
      return {
        title: coveredBySomeone
          ? "Your meal is covered! Enjoy your chop. Someone made it possible."
          : "Waiting for the vendor",
        body: `Paid. ${order.vendor.name} has a few minutes to accept. If they don't, ChooLink will refund you to the account you paid with.`,
      };
    case "ACCEPTED":
      return {
        title: "Accepted",
        body: `${order.vendor.name} accepted your order and will start on it shortly.`,
      };
    case "PREPARING":
      return {
        title: "Your chop is being prepared!",
        body: pickup
          ? "We'll tell you when it's ready to collect."
          : "We'll tell you when it's on the way.",
      };
    case "READY":
      return pickup
        ? {
            title: "Ready for pickup",
            body: `Go to ${order.vendor.name} and tell them your collection code when you collect.`,
          }
        : { title: "Ready", body: "Your food is packed and waiting for the delivery guy." };
    case "OUT_FOR_DELIVERY":
      return {
        title: "On the way",
        body: "The delivery guy is bringing your food. Tap “I've received my food” once you have it.",
      };
    case "DELIVERY_ATTEMPTED":
      return {
        title: "The delivery guy couldn't reach you",
        body:
          order.delivery?.lastAttemptNote ??
          "The vendor will arrange another attempt. Keep your phone close.",
      };
    case "COMPLETED":
      return { title: "Completed. Enjoy your chop!", body: "Thanks for ordering with ChooLink." };
    case "REJECTED":
      if (order.timedOut === true) {
        return {
          title: "Acceptance time passed",
          body: `The vendor did not accept your order in time. ${order.refunds.length ? refundPromise(order.refunds) : "ChooLink will refund your payment to the account you paid with."}`,
        };
      }
      return {
        title: "The vendor couldn't take this order",
        body: order.rejectionReason
          ? `Reason: ${order.rejectionReason}. ${refundPromise(order.refunds)}`
          : refundPromise(order.refunds),
      };
    case "CANCELLED": {
      const cancellationDetails = order.cancellationReason
        ? `Reason: ${order.cancellationReason}.`
        : "This order was cancelled.";
      const cancelledBy =
        order.cancelledBy === "CUSTOMER"
          ? "You cancelled this order."
          : order.cancelledBy === "VENDOR"
            ? `The vendor cancelled this order.`
            : order.cancelledBy === "ADMIN"
              ? "ChooLink cancelled this order."
              : "";
      const refundDetails = order.refunds.length
        ? refundPromise(order.refunds)
        : order.paymentStatus !== "UNPAID"
          ? "ChooLink will return your payment to the account you paid with."
          : null;
      return {
        title: order.cancelledBy === "CUSTOMER" ? "You cancelled this order" : "Order cancelled",
        body: [cancelledBy, cancellationDetails, refundDetails]
          .filter(Boolean)
          .join(" "),
      };
    }
    case "EXPIRED":
      return { title: "Expired", body: "It was not paid in time, so nothing was charged." };
  }
}
