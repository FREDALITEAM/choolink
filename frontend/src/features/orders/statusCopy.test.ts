import { describe, expect, it } from "vitest";
import type { RefundDto } from "@/lib/api/types/order";
import { refundPromise } from "./statusCopy";

const pendingRefund: RefundDto = {
  id: "refund-1",
  orderId: "order-1",
  amountGhs: "12.50",
  reason: "Vendor rejection",
  status: "PENDING_APPROVAL",
  dueBy: "2026-12-02T12:00:00.000Z",
  overdue: false,
  completedAt: null,
  createdAt: "2026-11-27T12:00:00.000Z",
};

describe("refundPromise", () => {
  it("uses the promised amount and due date for an open refund", () => {
    expect(refundPromise([pendingRefund])).toBe(
      "GH₵12.50 will be refunded to the account you paid with by Wednesday 2 December.",
    );
  });

  it("uses completed wording after the money is returned", () => {
    expect(refundPromise([{ ...pendingRefund, status: "COMPLETED" }])).toBe(
      "GH₵12.50 has been refunded to the account you paid with.",
    );
  });
});
