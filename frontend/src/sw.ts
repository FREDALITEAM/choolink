/// <reference lib="webworker" />
/**
 * ChooLink service worker (built by @serwist/turbopack, served at /serwist/sw.js).
 *
 * Caching follows CLAUDE.md §6: only the public marketplace and static assets are ever cached. Payments, pay links, delivery
 * links, orders, accounts, the vendor workspace, the admin console, sessions and every other API call always go to the
 * network. Nothing is queued for background replay: an order or a payment must never be sent twice.
 */
import {
  CacheableResponsePlugin,
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
  type PrecacheEntry,
  type RuntimeCaching,
  type SerwistGlobalConfig,
} from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const DAY = 24 * 60 * 60;
const CACHE_VERSION = "v2";
const sameOrigin = (url: URL) => url.origin === self.location.origin;
const imageOrigin = process.env.NEXT_PUBLIC_IMAGE_ORIGIN
  ? new URL(process.env.NEXT_PUBLIC_IMAGE_ORIGIN).origin
  : null;

/** Paths whose pages and data are private or money-related: never cached. */
const PRIVATE =
  /^\/(pay|payment|payments|delivery|orders|account|vendor|admin|checkout|cart|notifications|thank-yous|login|register|verify|verify-email|forgot|reset)(\/|$)/;
const marketplaceCache = (cacheName: string) =>
  new StaleWhileRevalidate({
    cacheName,
    plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: DAY })],
  });

const runtimeCaching: RuntimeCaching[] = [
  // Sessions and all API calls, including marketplace availability, are never cached.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/api/session/"),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/api/"),
    handler: new NetworkOnly(),
  },
  // Private pages (documents and React Server Component payloads alike).
  {
    matcher: ({ url }) => sameOrigin(url) && PRIVATE.test(url.pathname),
    handler: new NetworkFirst({
      cacheName: `choolink-private-navigation-${CACHE_VERSION}`,
      networkTimeoutSeconds: 4,
      plugins: [
        {
          cacheWillUpdate: async () => null,
          handlerDidError: async () =>
            (await caches.match("/offline.html")) ??
            new Response(
              "<!doctype html><title>Offline</title><h1>You are offline</h1><p>Reconnect and try again.</p>",
              { headers: { "Content-Type": "text/html; charset=utf-8" } },
            ),
        },
      ],
    }),
  },
  {
    matcher: ({ request, url }) => sameOrigin(url) && request.mode === "navigate",
    handler: new NetworkFirst({
      cacheName: `choolink-navigation-${CACHE_VERSION}`,
      networkTimeoutSeconds: 4,
      plugins: [
        new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: DAY }),
        {
          handlerDidError: async () =>
            (await caches.match("/offline.html")) ??
            new Response(
              "<!doctype html><title>Offline</title><h1>You are offline</h1><p>Reconnect and try again.</p>",
              { headers: { "Content-Type": "text/html; charset=utf-8" } },
            ),
        },
      ],
    }),
  },
  // Optimised images.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/_next/image"),
    handler: marketplaceCache(`choolink-images-${CACHE_VERSION}`),
  },
  // Public R2/custom-domain photos are immutable public assets; cache opaque and normal responses for fast repeat views.
  ...(imageOrigin
    ? [
        {
          matcher: ({ request, url }) =>
            request.destination === "image" && url.origin === imageOrigin,
          handler: new CacheFirst({
            cacheName: `choolink-image-cdn-${CACHE_VERSION}`,
            plugins: [
              new CacheableResponsePlugin({ statuses: [0, 200] }),
              new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * DAY }),
            ],
          }),
        } satisfies RuntimeCaching,
      ]
    : []),
  // Build assets are content-hashed; whatever was not precached is cached on first use.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/_next/static/"),
    handler: new CacheFirst({
      cacheName: `choolink-static-${CACHE_VERSION}`,
      plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 30 * DAY })],
    }),
  },
  // Food photos served by the backend through /uploads.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/uploads/"),
    handler: marketplaceCache(`choolink-uploads-${CACHE_VERSION}`),
  },
  // Unmatched same-origin requests: network only. Other cross-origin resources remain untouched.
  { matcher: ({ url }) => sameOrigin(url), handler: new NetworkOnly() },
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // A new version takes over by itself, without asking: an open page keeps running until its next full load, which then
  // gets the new version. Nothing is reloaded under the person's feet.
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                /^choolink-(navigation|private-navigation|static|uploads|images|image-cdn)-/.test(
                  name,
                ) && !name.endsWith(`-${CACHE_VERSION}`),
            )
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

/* ------------------------------------------------------------------ push */

type PushPayload = {
  v?: number;
  id?: string;
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  data?: Record<string, unknown> | null;
};

self.addEventListener("push", (event) => {
  let payload: PushPayload = {};
  try {
    payload = event.data ? (event.data.json() as PushPayload) : {};
  } catch {
    payload = { body: event.data?.text() };
  }
  const title = payload.title || "ChooLink";
  const data = payload.data ?? {};
  const orderId = typeof data.orderId === "string" ? data.orderId : null;
  const orderCode = typeof data.orderCode === "string" ? data.orderCode : null;
  const isOrderAlert =
    typeof data.orderId === "string" && (data.sound === "new-order" || data.reminder === true);
  const url =
    isOrderAlert && orderId
      ? `/vendor/orders/${encodeURIComponent(orderId)}`
      : payload.url && payload.url.startsWith("/")
        ? payload.url
        : "/notifications";
  const tag = orderId ?? payload.tag;
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body: payload.body ?? (orderCode ? `Order ${orderCode} is waiting for you.` : ""),
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag,
        ...(tag ? { renotify: true } : {}),
        ...(isOrderAlert ? { requireInteraction: true, vibrate: [250, 150, 250, 150, 500] } : {}),
        data: { url, id: payload.id ?? null, ...data },
      } as NotificationOptions);
      if (isOrderAlert) {
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of clients) client.postMessage({ type: "NEW_ORDER_ALERT", orderId });
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data as { url?: string } | null)?.url ?? "/",
    self.location.origin,
  );
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = windows.find((w) => new URL(w.url).origin === target.origin);
      if (same) {
        const navigated = await same.navigate(target.href);
        return (navigated ?? same).focus();
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});

/** The browser replaced the subscription (keys rotated or it expired): register the new one with ChooLink. */
self.addEventListener("pushsubscriptionchange", (event) => {
  const change = event as Event & {
    oldSubscription?: PushSubscription | null;
    newSubscription?: PushSubscription | null;
    waitUntil: (p: Promise<unknown>) => void;
  };
  change.waitUntil(
    (async () => {
      let subscription = change.newSubscription ?? null;
      if (!subscription) {
        const res = await fetch("/api/bff/push/config", {
          headers: { "X-CL-Client": "web" },
          credentials: "same-origin",
        });
        const key = res.ok
          ? ((await res.json()) as { data?: { publicKey?: string | null } }).data?.publicKey
          : null;
        if (!key) return;
        subscription = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        });
      }
      const json = subscription.toJSON();
      await fetch("/api/bff/push/subscriptions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CL-Client": "web" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          expirationTime: json.expirationTime ?? null,
          deviceLabel: null,
        }),
      });
    })().catch((error) => {
      console.error("Could not renew the push subscription.", error);
    }),
  );
});

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// A page that cannot be fetched (offline, never cached) gets the precached, self-contained offline page.
serwist.setCatchHandler(async ({ request }) => {
  if (request.destination === "document") {
    return (await serwist.matchPrecache("/offline.html")) ?? Response.error();
  }
  if (request.destination === "image") {
    return new Response(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#f0f4fa"/><path d="M13 38h38M18 40h28c-2 5-6 8-14 8s-12-3-14-8Z" fill="#102d59" opacity=".32"/></svg>',
      {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "image/svg+xml",
        },
      },
    );
  }
  return Response.error();
});

serwist.addEventListeners();
