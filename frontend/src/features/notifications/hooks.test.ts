import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  applyVendorOrderNotificationsRead,
  cachePushedNotification,
  notificationKeys,
  type NotificationDto,
} from "./hooks";

const pushed: NotificationDto = {
  id: "notification-1",
  vendorId: "vendor-1",
  type: "VENDOR_NEW_ORDER",
  title: "New order",
  body: "A new order has arrived.",
  url: "/vendor/orders/order-1",
  data: { orderId: "order-1" },
  read: false,
  readAt: null,
  createdAt: "2026-12-31T20:00:00.000Z",
};

describe("cachePushedNotification", () => {
  it("updates the unread badge and notification lists immediately", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationKeys.unread(), 4);
    queryClient.setQueryData([...notificationKeys.unread(), "vendor-1"], 2);

    cachePushedNotification(queryClient, pushed);

    expect(queryClient.getQueryData(notificationKeys.unread())).toBe(5);
    expect(queryClient.getQueryData([...notificationKeys.unread(), "vendor-1"])).toBe(3);
    expect(queryClient.getQueryData(notificationKeys.list())).toMatchObject({
      pages: [{ data: [pushed], meta: { page: 1, total: 1 } }],
    });
    expect(queryClient.getQueryData(notificationKeys.list("vendor-1"))).toMatchObject({
      pages: [{ data: [pushed], meta: { page: 1, total: 1 } }],
    });
  });

  it("does not duplicate a notification or increment its counts twice", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationKeys.unread(), 4);

    cachePushedNotification(queryClient, pushed);
    cachePushedNotification(queryClient, pushed);

    expect(queryClient.getQueryData(notificationKeys.unread())).toBe(5);
    expect(queryClient.getQueryData(notificationKeys.list())).toMatchObject({
      pages: [{ data: [pushed] }],
    });
  });
});

describe("applyVendorOrderNotificationsRead", () => {
  it("marks only returned notification ids and sets the exact account unread count", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationKeys.unread(), 7);
    queryClient.setQueryData([...notificationKeys.unread(), "vendor-1"], 4);
    queryClient.setQueryData(notificationKeys.list("vendor-1"), {
      pages: [{
        data: [pushed, { ...pushed, id: "notification-2", read: false }],
        meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
        message: "",
      }],
      pageParams: [1],
    });

    applyVendorOrderNotificationsRead(queryClient, "vendor-1", {
      ids: ["notification-1"],
      count: 1,
      unread: 6,
    });

    expect(queryClient.getQueryData(notificationKeys.unread())).toBe(6);
    expect(queryClient.getQueryData([...notificationKeys.unread(), "vendor-1"])).toBe(3);
    const list = queryClient.getQueryData<{ pages: Array<{ data: NotificationDto[] }> }>(
      notificationKeys.list("vendor-1"),
    );
    expect(list?.pages[0].data[0]).toMatchObject({ id: "notification-1", read: true });
    expect(list?.pages[0].data[1]).toMatchObject({ id: "notification-2", read: false });
  });
});
