/// <reference lib="webworker" />
/**
 * ChooLink service worker (built by @serwist/turbopack, served at /serwist/sw.js).
 *
 * Caching follows CLAUDE.md §6: only the public marketplace and static assets are ever cached. Payments, pay links, delivery
 * links, orders, accounts, the vendor workspace, the admin console, sessions and every other API call always go to the
 * network. Nothing is queued for background replay: an order or a payment must never be sent twice.
 */
import {
  CacheFirst,
  ExpirationPlugin,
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
const sameOrigin = (url: URL) => url.origin === self.location.origin;

/** Paths whose pages and data are private or money-related: never cached. */
const PRIVATE =
  /^\/(pay|payment|payments|delivery|orders|account|vendor|admin|checkout|cart|notifications|thank-yous|login|register|verify|forgot|reset)(\/|$)/;
/** Server-rendered public marketplace pages that may be shown from the cache when offline. */
const MARKETPLACE_PAGE = /^\/($|explore(\/|$)|meals\/|vendors(\/|$)|categories\/)/;

const marketplaceCache = (cacheName: string) =>
  new StaleWhileRevalidate({
    cacheName,
    plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: DAY })],
  });

const runtimeCaching: RuntimeCaching[] = [
  // Sessions and every API call except the public marketplace: network only.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/api/session/"),
    handler: new NetworkOnly(),
  },
  {
    matcher: ({ url, request }) =>
      sameOrigin(url) &&
      request.method === "GET" &&
      url.pathname.startsWith("/api/bff/marketplace/"),
    handler: marketplaceCache("marketplace-api"),
  },
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/api/"),
    handler: new NetworkOnly(),
  },
  // Private pages (documents and React Server Component payloads alike).
  {
    matcher: ({ url }) => sameOrigin(url) && PRIVATE.test(url.pathname),
    handler: new NetworkOnly(),
  },
  // Optimised images.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/_next/image"),
    handler: marketplaceCache("images"),
  },
  // Build assets are content-hashed; whatever was not precached is cached on first use.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/_next/static/"),
    handler: new CacheFirst({
      cacheName: "static",
      plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 30 * DAY })],
    }),
  },
  // Public marketplace pages and their RSC payloads.
  {
    matcher: ({ url, request }) =>
      sameOrigin(url) && request.method === "GET" && MARKETPLACE_PAGE.test(url.pathname),
    handler: marketplaceCache("pages"),
  },
  // Food photos served by the backend through /uploads.
  {
    matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith("/uploads/"),
    handler: marketplaceCache("uploads"),
  },
  // Unmatched same-origin requests: network only. Do not intercept cross-origin images:
  // the browser loads R2 directly, avoiding opaque-response caching and SW error fallbacks.
  { matcher: ({ url }) => sameOrigin(url), handler: new NetworkOnly() },
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // A new version waits until the person chooses "Refresh" (never in the middle of a checkout or payment).
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching,
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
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
  const url = payload.url && payload.url.startsWith("/") ? payload.url : "/notifications";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body ?? "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.tag,
      // a newer message with the same tag should still alert the person
      ...(payload.tag ? { renotify: true } : {}),
      data: { url, id: payload.id ?? null, ...(payload.data ?? {}) },
    } as NotificationOptions),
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
      const same = windows.find((w) => new URL(w.url).pathname === target.pathname);
      if (same) return same.focus();
      const any = windows.find((w) => new URL(w.url).origin === target.origin);
      if (any) {
        await any.focus();
        return any.navigate(target.href);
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
    })().catch(() => undefined),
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
