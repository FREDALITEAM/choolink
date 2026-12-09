type PushPayload = {
  id?: unknown;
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
  notification: { close(): void; data?: unknown };
  waitUntil(promise: Promise<unknown>): void;
};

type WindowClientLike = {
  url: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<WindowClientLike | null>;
  postMessage(message: unknown): void;
};

type PushWorkerScope = {
  location: { origin: string };
  registration: {
    showNotification(title: string, options: NotificationOptions): Promise<void>;
  };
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
    const tag = stringValue(payload.tag) ?? orderId;
    const title = stringValue(payload.title) ?? "ChooLink";
    const body = stringValue(payload.body) ?? "You have a new update.";
    const options = {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      ...(tag ? { tag, renotify: true } : {}),
      ...(isOrderAlert ? { requireInteraction: true, vibrate: [250, 150, 250, 150, 500] } : {}),
      data: { url, id, ...data },
    } as NotificationOptions & { renotify?: boolean; vibrate?: number[] };

    let display: Promise<void>;
    try {
      display = scope.registration.showNotification(title, options);
    } catch (error) {
      display = Promise.reject(error);
    }

    event.waitUntil(
      (async () => {
        try {
          await display;
        } catch (error) {
          console.error("Could not display a push notification.", error);
          try {
            await scope.registration.showNotification("ChooLink", {
              body: "You have a new update.",
              icon: "/icons/icon-192.png",
              badge: "/icons/icon-192.png",
            });
          } catch (fallbackError) {
            console.error("Could not display the fallback push notification.", fallbackError);
            return;
          }
        }

        try {
          const windows = await scope.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          for (const client of windows) client.postMessage({ type: "push-received", id, url });
        } catch (error) {
          console.error("Could not notify open ChooLink tabs about a push.", error);
        }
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
    event.waitUntil(
      (async () => {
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
