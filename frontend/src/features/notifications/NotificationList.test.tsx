// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationItems } from "./NotificationList";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/hooks/useNowMinute", () => ({ useNowMinute: () => null }));
vi.mock("./hooks", () => ({ useMarkRead: () => ({ markRead: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ sessionApi: { post: vi.fn() } }));

afterEach(cleanup);

describe("NotificationItems", () => {
  it("shows the server title and body as plain text", () => {
    const title = "Order accepted. Your order number is 06";
    const body = "The vendor wrote <b>ready</b>.";

    render(
      <NotificationItems
        items={[
          {
            id: "notification-1",
            vendorId: null,
            type: "ORDER_ACCEPTED",
            title,
            body,
            url: "/orders/order-1",
            data: null,
            read: false,
            readAt: null,
            createdAt: "2026-12-09T08:00:00.000Z",
          },
        ]}
      />,
    );

    expect(screen.getByText(title).className).toContain("line-clamp-2");
    expect(screen.getByText(body)).toBeTruthy();
    expect(screen.queryByText("ready", { selector: "b" })).toBeNull();
  });
});
