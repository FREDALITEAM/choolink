import { describe, expect, it, vi } from "vitest";
import { installPushHandlers } from "./workerPush";

type Listener = (event: never) => void;

function makeWorker() {
  const listeners = new Map<string, Listener>();
  const shown: Array<{ title: string; options: NotificationOptions }> = [];
  const client = {
    url: "https://choolink.test/",
    focus: vi.fn().mockResolvedValue(undefined),
    navigate: vi.fn().mockImplementation(async (url: string) => ({ ...client, url })),
    postMessage: vi.fn(),
  };
  const scope = {
    location: { origin: "https://choolink.test" },
    navigator: {
      setAppBadge: vi.fn().mockResolvedValue(undefined),
    },
    registration: {
      showNotification: vi.fn(async (title: string, options: NotificationOptions) => {
        shown.push({ title, options });
      }),
    },
    fetch: vi.fn().mockResolvedValue({ ok: true }),
    clients: {
      matchAll: vi.fn().mockResolvedValue([client]),
      openWindow: vi.fn().mockResolvedValue(client),
    },
    addEventListener: vi.fn((type: string, listener: Listener) => listeners.set(type, listener)),
  };
  installPushHandlers(scope);
  return { listeners, shown, scope, client };
}

function push(scope: ReturnType<typeof makeWorker>["scope"], data: unknown) {
  let waited: Promise<unknown> | undefined;
  const event = {
    data:
      data === null
        ? null
        : {
            json: () => {
              if (data instanceof Error) throw data;
              return data;
            },
          },
    waitUntil: (promise: Promise<unknown>) => {
      waited = promise;
    },
  };
  const listener = scope.addEventListener.mock.calls.find(([type]) => type === "push")?.[1];
  if (!listener) throw new Error("Push listener was not installed.");
  (listener as unknown as (value: typeof event) => void)(event);
  return waited;
}

describe("service worker push handlers", () => {
  it.each([
    [
      "valid",
      { id: "n1", title: "Ready", body: "Collect now", url: "/orders/o1", tag: "order-o1" },
    ],
    ["missing fields", { title: "A title" }],
    ["invalid JSON", new Error("invalid JSON")],
    ["empty", null],
  ])("always displays a notification for %s payloads", async (_label, payload) => {
    const worker = makeWorker();
    const completion = push(worker.scope, payload);
    expect(completion).toBeDefined();
    await completion;
    expect(worker.scope.registration.showNotification).toHaveBeenCalledTimes(1);
    expect(worker.shown[0].title).toBeTruthy();
  });

  it("uses the app root when the payload has no safe destination", async () => {
    const worker = makeWorker();
    await push(worker.scope, { title: "Update" });

    expect(worker.shown[0].options.data).toMatchObject({ url: "/" });
  });

  it("uses the payload tag and requests a fresh alert when replacing an order update", async () => {
    const worker = makeWorker();
    await push(worker.scope, {
      id: "n1",
      title: "Ready",
      body: "Collect now",
      url: "/orders/o1",
      tag: "order-o1",
    });

    expect(worker.shown[0].options.tag).toBe("order-o1");
    expect(worker.shown[0].options.badge).toBe("/icons/notification-badge.png");
    expect((worker.shown[0].options as NotificationOptions & { renotify?: boolean }).renotify).toBe(
      true,
    );
    expect(worker.scope.navigator.setAppBadge).toHaveBeenCalledOnce();
    expect(worker.client.postMessage).toHaveBeenCalledWith({
      type: "push-received",
      id: "n1",
      url: "/orders/o1",
    });
  });

  it("forwards the persisted notification to open pages for an immediate update", async () => {
    const worker = makeWorker();
    await push(worker.scope, {
      id: "notification-1",
      type: "ORDER_READY",
      vendorId: null,
      createdAt: "2026-12-31T20:00:00.000Z",
      title: "Order ready",
      body: "Your order is ready.",
      url: "/orders/order-1",
      data: { orderId: "order-1" },
    });

    expect(worker.client.postMessage).toHaveBeenCalledWith({
      type: "push-received",
      id: "notification-1",
      url: "/orders/order-1",
      notification: {
        id: "notification-1",
        vendorId: null,
        type: "ORDER_READY",
        title: "Order ready",
        body: "Your order is ready.",
        url: "/orders/order-1",
        data: { orderId: "order-1" },
        read: false,
        readAt: null,
        createdAt: "2026-12-31T20:00:00.000Z",
      },
    });
  });

  it.each([
    ["good", { url: "/orders/o1" }, "https://choolink.test/orders/o1"],
    ["off-site", { url: "//evil.com/path" }, "https://choolink.test/"],
    ["missing", {}, "https://choolink.test/"],
  ])("keeps notification clicks on-site for %s urls", async (_label, data, expected) => {
    const worker = makeWorker();
    let waited: Promise<unknown> | undefined;
    const event = {
      notification: { close: vi.fn(), data },
      waitUntil: (promise: Promise<unknown>) => {
        waited = promise;
      },
    };
    const listener = worker.scope.addEventListener.mock.calls.find(
      ([type]) => type === "notificationclick",
    )?.[1];
    if (!listener) throw new Error("Click listener was not installed.");
    (listener as unknown as (value: typeof event) => void)(event);
    await waited;

    expect(event.notification.close).toHaveBeenCalledOnce();
    expect(worker.client.navigate).toHaveBeenCalledWith(expected);
  });

  it("marks a clicked push notification as read before opening it", async () => {
    const worker = makeWorker();
    let waited: Promise<unknown> | undefined;
    const event = {
      notification: { close: vi.fn(), data: { id: "notification-1", url: "/orders/order-1" } },
      waitUntil: (promise: Promise<unknown>) => {
        waited = promise;
      },
    };
    const listener = worker.scope.addEventListener.mock.calls.find(
      ([type]) => type === "notificationclick",
    )?.[1];
    if (!listener) throw new Error("Click listener was not installed.");
    (listener as unknown as (value: typeof event) => void)(event);
    await waited;

    expect(worker.scope.fetch).toHaveBeenCalledWith(
      "/api/bff/notifications/notification-1/read",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );
    expect(worker.client.navigate).toHaveBeenCalledWith("https://choolink.test/orders/order-1");
  });

  it("reuses the vendor order tag for the timeout notification so it replaces the stale alert", async () => {
    const worker = makeWorker();
    await push(worker.scope, {
      id: "timeout-1",
      title: "Order timed out",
      body: "The order timed out.",
      url: "/vendor/orders/order-1",
    });

    expect(worker.shown[0].options.tag).toBe("order-1");
  });
});
