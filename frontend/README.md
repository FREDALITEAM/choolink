# ChooLink web app

The ChooLink frontend: a Ghana food marketplace PWA for customers, vendors and the ChooLink team. Next.js 16 (App Router,
Cache Components, Turbopack), React 19, TypeScript, Tailwind CSS 4, Radix UI, TanStack Query, Serwist.

It talks to the ChooLink API (`../api`) only through its own server: the browser never sees the API's address or any
token.

## Setup

Requirements: Node.js 22+, the ChooLink API running (see `../api`), Google Chrome for the end-to-end tests.

```bash
npm install
cp .env.example .env.local   # then fill it in
npm run dev                  # http://localhost:3001
```

### Environment

| Variable | Where it is used | Example |
|---|---|---|
| `API_URL` | Server only. The API's origin; the BFF and server-rendered pages call it. Never prefix it with `NEXT_PUBLIC_`. | `http://localhost:3000` |
| `NEXT_PUBLIC_APP_URL` | This app's public URL: share links, metadata, CSRF origin check, delivery links. | `https://choolink.app` |
| `NEXT_PUBLIC_APP_NAME` | Shown in titles. | `ChooLink` |
| `NEXT_PUBLIC_IMAGE_ORIGIN` | Required when images are stored in Cloudflare R2. Set it to the public image origin only (the origin of the API's `R2_PUBLIC_BASE_URL`); it is added to CSP `img-src`/`connect-src` and Next.js image `remotePatterns` at build time. Leave empty with local storage (`/uploads`). | `https://images.choolink.app` |
| `NEXT_PUBLIC_SW_DEV` | Optional. `1` registers the service worker in `npm run dev` (it is production-only by default). | |

**The API must point back at this app:** set the API's `FRONTEND_URL` to exactly `NEXT_PUBLIC_APP_URL`. The API builds
the Paystack `callback_url` (`/payment/result`), Pay for Me links (`/pay/…`) and administrator activation links
(`/admin/activate`) from it.

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server on port 3001. |
| `npm run build` / `npm start` | Production build, then serve it on port 3001. |
| `npm run lint`, `npm run typecheck`, `npm test` | ESLint, TypeScript (after `next typegen`), Vitest unit tests. |
| `npm run e2e` | Playwright smoke, edge-case and accessibility tests (see below). |
| `npm run lighthouse` | Lighthouse (mobile) on Home, a meal, Checkout and Vendor orders; reports in `lighthouse-reports/`. |
| `npm run icons` | Regenerates the PWA icons and favicon from `public/brand/symbol.svg` with the installed Chrome. |
| `node scripts/first-load.mjs <url>` | First-load JavaScript of a page, gzipped. |

## Architecture

```
src/
  app/               routes: (customer), (auth), (public) pay/payment pages, delivery, vendor, admin, api/bff, api/session
  components/ui      design-system primitives (Button, Dialog, Sheet, FormField, DataTable…)
  components/shared  product components used across areas (FoodCard, StatusBadge, CountdownPill, ImageUploader…)
  features/          one folder per area: hooks, views and dialogs (marketplace, cart, checkout, orders, payForMe,
                     community, account, vendor, admin, notifications, delivery)
  lib/               API client and types, formatting (money as strings, phones, dates), hooks, PWA helpers
  sw.ts              the service worker (built by @serwist/turbopack, served at /serwist/sw.js)
e2e/                 Playwright tests
docs/                DESIGN.md (tokens, components), SCREENS.md (every screen and its endpoints)
```

- **Money** is always the API's GHS string, formatted with `formatGhs`. The browser never computes a price that is
  charged; totals come from `POST /orders/quote`.
- **Data:** server components read public data (`lib/marketplace/server.ts`, cached 30 s; `/config` cached 5 min); client
  components use TanStack Query through `lib/api/client.ts`.
- **Permissions:** the API decides. The admin console hides pages and buttons the role cannot use
  (`RequirePermission`, `hasPermission`), and vendor owner-only screens are read-only for staff.

### How the BFF works

- `app/api/bff/[...path]` forwards browser calls to `API_URL/api/v1/...`. It adds the access token from the httpOnly
  `cl_at` cookie and the vendor workspace from `cl_vendor` (as `X-Vendor-Id`), passes CSV and multipart through, and
  refreshes the session once when the token has expired (one shared refresh per server process).
- `app/api/session/{login,verify,activate,logout,me,refresh,vendor}` are the only routes that receive tokens; they set
  or clear the cookies (`HttpOnly`, `SameSite=Lax`, `Secure` in production) and return the user, never a token.
- Writes need the `X-CL-Client: web` header and a same-origin `Origin` (CSRF). Token endpoints, webhooks and cron are
  not reachable through the BFF.
- `src/proxy.ts` sends visitors of private areas to `/login?next=…` (or refreshes first), with safe `next` values only.

### Caching and offline

The service worker precaches only the shell and the offline page. It caches same-origin optimized images and `/uploads`
images stale-while-revalidate for a day, and caches images from the configured `NEXT_PUBLIC_IMAGE_ORIGIN` cache-first
for up to 30 days (including opaque browser image responses). It never caches marketplace pages or API responses so vendor availability
stays current after updates, and never caches orders, payments, pay links,
delivery links, accounts, the vendor workspace, the admin console, sessions or any other API call. Nothing is queued
for replay. While offline, buttons that send changes are disabled.

### Security headers

`next.config.ts` sets a Content Security Policy (same-origin by default; only the configured image origin is additionally
allowed for image display and fetches; inline scripts are allowed because Next.js inlines its bootstrap in prerendered
pages; Paystack is a full-page redirect), `X-Frame-Options: DENY`,
`Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera disabled) and, on HTTPS,
HSTS. Delivery, pay and payment pages are `no-store` and `noindex`.

## Deploying on Vercel

1. Import the repository with `frontend` as the root directory; the framework preset is Next.js.
2. Set `API_URL` (the API's public origin), `NEXT_PUBLIC_APP_URL` (the Vercel or custom domain), `NEXT_PUBLIC_APP_NAME`,
   and `NEXT_PUBLIC_IMAGE_ORIGIN` to the R2 public origin if the API uses R2. This is a build-time setting; redeploy after changing it.
3. Set the API's `FRONTEND_URL` to the same `NEXT_PUBLIC_APP_URL`. Set `BFF_CLIENT_IP_SECRET` (at least 32 characters) to
   the same value here and on the API: every call from the BFF carries the visitor's IP, taken from Vercel's
   `x-vercel-forwarded-for` (never a header the browser controls) and signed with HMAC-SHA256, so the API rate-limits
   each visitor rather than this server. Without it, all visitors share one rate-limit budget.
4. The frontend stores access and refresh tokens in separate `HttpOnly`, `SameSite=Lax` cookies; the refresh cookie
   lasts 30 days to match the API's `REFRESH_TOKEN_TTL_DAYS`. While a page is open, it refreshes the session about
   60 seconds before access-token expiry. Multiple frontend instances are supported: the API accepts a just-replaced
   refresh token for a 60-second grace period and returns the same rotated refresh token with a fresh access token,
   while the frontend's per-instance single-flight lock still avoids duplicate refreshes handled by the same instance.

## End-to-end tests

The tests run against a running app and the **local** backend with its database (they read one-time codes from the
SMS outbox and, where noted, write a payment stand-in). Never point them at production.

```bash
npm run build && npm start      # or npm run dev
E2E_BASE_URL=http://localhost:3001 \
E2E_CUSTOMER_PHONE=+2332… E2E_CUSTOMER_PASSWORD=… \
E2E_VENDOR_PHONE=+2332… E2E_VENDOR_PASSWORD=… \
E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… \
E2E_SUPPORT_EMAIL=… E2E_SUPPORT_PASSWORD=… \
npm run e2e
```

- The vendor must be selling (verified, payout active, open) with at least one available meal and a delivery zone. The
  admin needs `VENDORS_MANAGE`; the support account only the SUPPORT role.
- `E2E_DATABASE_URL` defaults to `DATABASE_URL` in `../api/.env`; `E2E_API_URL` to `http://localhost:3000/api/v1`.
- **Payments:** Paystack's hosted checkout shows a bot check to automated browsers. The tests therefore confirm
  payments with a stand-in (`confirmPaymentStandIn` in `e2e/helpers.ts`) that writes what the API's `applyPaid` writes.
  With `E2E_PAYSTACK=1` (backend reaching Paystack in test mode) the first test instead goes through "I'll pay" up to
  Paystack's page.
- Chrome is used through `channel: "chrome"`; set `E2E_CHROME_CHANNEL=chromium` after `npx playwright install chromium`.
