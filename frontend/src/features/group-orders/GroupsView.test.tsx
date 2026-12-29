// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroupsView } from "./GroupsView";
import { GroupPaymentState } from "./GroupPaymentState";

const mocks = vi.hoisted(() => ({
  useMe: vi.fn(),
  useGroupOrders: vi.fn(),
}));

vi.mock("@/features/auth/hooks", () => ({ useMe: mocks.useMe }));
vi.mock("./hooks", () => ({ useGroupOrders: mocks.useGroupOrders }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("GroupsView", () => {
  it("renders the API's data array and does not expect an items wrapper", () => {
    mocks.useMe.mockReturnValue({ isPending: false, data: { id: "customer-1" } });
    mocks.useGroupOrders.mockReturnValue({
      isPending: false,
      isError: false,
      isFetching: false,
      data: {
        data: [
          {
            id: "group-1",
            code: "ABCD1234",
            title: "Lunch together",
            status: "OPEN",
            isHost: true,
            vendor: { id: "vendor-1", name: "Chop House", slug: "chop-house" },
            fulfilment: "PICKUP",
            closesAt: "2026-12-29T14:00:00.000Z",
            people: 2,
            orderId: null,
            awaitingPayment: false,
            order: null,
            createdAt: "2026-12-29T13:00:00.000Z",
          },
        ],
      },
    });

    render(<GroupsView />);

    expect(screen.getByRole("link", { name: "Lunch together" })).toBeTruthy();
    expect(screen.getByText("Chop House")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Lunch together/ }).getAttribute("href")).toBe(
      "/groups/group-1",
    );
  });

  it("shows payment status and links the host to the order payment screen", () => {
    mocks.useMe.mockReturnValue({ isPending: false, data: { id: "customer-1" } });
    mocks.useGroupOrders.mockReturnValue({
      isPending: false,
      isError: false,
      isFetching: false,
      data: {
        data: [
          {
            id: "group-unpaid",
            code: "ABCD1234",
            title: "Host payment due",
            status: "PLACED",
            isHost: true,
            vendor: { id: "vendor-1", name: "Chop House", slug: "chop-house" },
            fulfilment: "PICKUP",
            closesAt: "2026-12-29T14:00:00.000Z",
            people: 2,
            orderId: "order-1",
            awaitingPayment: true,
            order: {
              code: "CL-1234",
              status: "AWAITING_PAYMENT",
              paymentStatus: "UNPAID",
            },
            createdAt: "2026-12-29T13:00:00.000Z",
          },
        ],
      },
    });

    render(<GroupsView />);

    expect(screen.getByText("Awaiting payment")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pay now" }).getAttribute("href")).toBe(
      "/orders/order-1",
    );
    expect(screen.queryByText("PLACED")).toBeNull();
  });

  it("shows non-hosts that the host still needs to pay and renders the order state after payment", () => {
    const order = { id: "order-2", status: "PREPARING" as const };

    const { rerender } = render(
      <GroupPaymentState
        awaitingPayment
        isHost={false}
        orderId="order-2"
        order={order}
      />,
    );
    expect(screen.getByText("Waiting for the host to pay")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Pay now" })).toBeNull();

    rerender(
      <GroupPaymentState
        awaitingPayment={false}
        isHost={false}
        orderId="order-2"
        order={order}
      />,
    );
    expect(screen.getByText("Preparing")).toBeTruthy();
    expect(screen.queryByText("Placed")).toBeNull();
  });
});
