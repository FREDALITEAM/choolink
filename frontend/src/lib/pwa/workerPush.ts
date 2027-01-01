type PushPayload = {
  id?: unknown;
  type?: unknown;
  vendorId?: unknown;
  createdAt?: unknown;
  title?: unknown;
  body?: unknown;
  url?: unknown;
  tag?: unknown;
  urgency?: unknown;
  data?: unknown;
};

type PushEventLike = {
  data: { json(): unknown } | null;
  waitUntil(promise: Promise<unknown>): void;
};

type NotificationClickEventLike = {
  action?: string;
  notification: { close(): void; data?: unknown };
  waitUntil(promise: Promise<unknown>): void;
};

type WorkerMessageEventLike = {
  data: unknown;
  waitUntil(promise: Promise<unknown>): void;
};

type DisplayedNotificationLike = {
  close(): void;
  data?: unknown;
};

type WindowClientLike = {
  url: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<WindowClientLike | null>;
  postMessage(message: unknown): void;
};

type PushWorkerScope = {
  location: { origin: string };
  navigator?: { setAppBadge?: (count?: number) => Promise<void> };
  registration: {
    showNotification(title: string, options: NotificationOptions): Promise<void>;
    getNotifications?(): Promise<readonly DisplayedNotificationLike[]>;
  };
  fetch(input: string, init?: RequestInit): Promise<unknown>;
  clients: {
    matchAll(options: {
      type: "window";
      includeUncontrolled: boolean;
    }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<WindowClientLike | null>;
  };
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: NotificationClickEventLike) => void,
  ): void;
  addEventListener(type: "message", listener: (event: WorkerMessageEventLike) => void): void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function relativeUrl(value: unknown, origin: string, fallback: string): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//"))
    return fallback;
  try {
    const url = new URL(value, origin);
    return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

function parsePayload(data: PushEventLike["data"]): PushPayload {
  if (!data) return {};
  try {
    const parsed: unknown = data.json();
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function installPushHandlers(scope: PushWorkerScope): void {
  scope.addEventListener("message", (event) => {
    if (!isRecord(event.data) || event.data.type !== "dismiss-order-push") return;
    const orderId = stringValue(event.data.orderId);
    if (!orderId) return;

    event.waitUntil(
      (async () => {
        try {
          const notifications = await scope.registration.getNotifications?.();
          for (const notification of notifications ?? []) {
            if (isRecord(notification.data) && notification.data.orderId === orderId)
              notification.close();
          }
        } catch (error) {
          console.error("Could not close push notifications for this order.", error);
        }
      })(),
    );
  });

  scope.addEventListener("push", (event) => {
    const payload = parsePayload(event.data);
    const data = isRecord(payload.data) ? payload.data : {};
    const orderId = stringValue(data.orderId);
    const isOrderAlert = Boolean(orderId && (data.sound === "new-order" || data.reminder === true));
    const url = relativeUrl(
      isOrderAlert && orderId ? `/vendor/orders/${encodeURIComponent(orderId)}` : payload.url,
      scope.location.origin,
      "/",
    );
    const id = stringValue(payload.id) ?? null;
    const linkedOrderId =
      orderId ?? url.match(/^\/vendor\/orders\/([^/?#]+)/)?.[1] ?? undefined;
    // Vendor order alerts share one browser-visible tag so a timeout/cancel update replaces a stale new-order card.
    const tag = linkedOrderId ?? stringValue(payload.tag);
    const title = stringValue(payload.title) ?? "ChooLink";
    const body = stringValue(payload.body) ?? "You have a new update.";
    const notificationId = stringValue(payload.id);
    const notificationType = stringValue(payload.type);
    const notification = notificationId && notificationType
      ? {
          id: notificationId,
          vendorId: stringValue(payload.vendorId) ?? null,
          type: notificationType,
          title,
          body,
          url: typeof payload.url === "string" ? url : null,
          data,
          read: false,
          readAt: null,
          createdAt: stringValue(payload.createdAt) ?? new Date().toISOString(),
        }
      : undefined;
    const options = {
      body,
      icon: "/icons/notification-icon.png",
      badge: "/icons/notification-badge.png",
      ...(tag ? { tag, renotify: true } : {}),
      ...(isOrderAlert ? { requireInteraction: true, vibrate: [250, 150, 250, 150, 500] } : {}),
      ...(orderId || url !== "/"
        ? {
            actions: [{ action: "open", title: isOrderAlert ? "Open order" : "View" }],
          }
        : {}),
      data: { url, id, ...data, ...(linkedOrderId ? { orderId: linkedOrderId } : {}) },
    } as NotificationOptions & {
      renotify?: boolean;
      vibrate?: number[];
      actions?: { action: string; title: string }[];
    };

    let display: Promise<void>;
    try {
      display = scope.registration.showNotification(title, options);
    } catch (error) {
      display = Promise.reject(error);
    }

    const notifyOpenClients = (async () => {
      try {
        const windows = await scope.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of windows)
          client.postMessage({
            type: "push-received",
            id: notificationId,
            url,
            ...(notification ? { notification } : {}),
          });
      } catch (error) {
        console.error("Could not notify open ChooLink tabs about a push.", error);
      }
    })();

    event.waitUntil(
      (async () => {
        try {
          await display;
        } catch (error) {
          console.error("Could not display a push notification.", error);
          try {
            await scope.registration.showNotification("ChooLink", {
              body: "You have a new update.",
              icon: "/icons/notification-icon.png",
              badge: "/icons/notification-badge.png",
            });
          } catch (fallbackError) {
            console.error("Could not display the fallback push notification.", fallbackError);
            return;
          }
        }

        try {
          await scope.navigator?.setAppBadge?.()?.catch(() => undefined);
        } catch {
          // App badging is optional across browsers.
        }
        await notifyOpenClients;
      })(),
    );
  });

  scope.addEventListener("notificationclick", (event) => {
    try {
      event.notification.close();
    } catch (error) {
      console.error("Could not close the clicked notification.", error);
    }

    const notificationData = isRecord(event.notification.data) ? event.notification.data : {};
    const path = relativeUrl(notificationData.url, scope.location.origin, "/");
    const target = new URL(path, scope.location.origin).href;
    const notificationId = stringValue(notificationData.id);
    event.waitUntil(
      (async () => {
        if (notificationId) {
          try {
            await scope.fetch(`/api/bff/notifications/${encodeURIComponent(notificationId)}/read`, {
              method: "POST",
              credentials: "same-origin",
              cache: "no-store",
              headers: { Accept: "application/json", "X-CL-Client": "web" },
            });
          } catch (error) {
            console.error("Could not mark the clicked notification as read.", error);
          }
        }
        try {
          const windows = await scope.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          const sameOrigin = windows.find((client) => {
            try {
              return new URL(client.url).origin === scope.location.origin;
            } catch {
              return false;
            }
          });
          if (sameOrigin) {
            const navigated = await sameOrigin.navigate?.(target);
            await (navigated ?? sameOrigin).focus();
            return;
          }
          await scope.clients.openWindow(target);
        } catch (error) {
          console.error("Could not open the clicked push notification.", error);
        }
      })(),
    );
  });
}
