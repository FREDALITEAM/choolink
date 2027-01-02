# ChooLink API

Backend for **ChooLink** – a food marketplace for Ghana where customers order from local vendors, pay with Paystack (MoMo or card), ask a friend to pay ("Pay for Me"), or post a public meal request that a stranger can fund ("community"). Vendors are paid automatically through Paystack split payments.

Built with Next.js App Router API routes, PostgreSQL (Neon) through TypeORM (migrations, transactions, raw SQL), mNotify SMS, Brevo/SMTP email, Cloudflare R2 images, Web Push.

## Contents
1. [Architecture](#1-architecture)
2. [Getting started](#2-getting-started)
3. [Roles and access](#3-roles-and-access)
4. [API conventions](#4-api-conventions)
5. [Business rules](#5-business-rules)
6. [Payments, split and refunds](#6-payments-split-and-refunds)
7. [Notifications (always on)](#7-notifications-always-on)
   - [7b. Finance: revenue, expenses and approvals](#7b-finance-revenue-expenses-and-approvals)
8. [Background jobs](#8-background-jobs)
9. [Analytics definitions](#9-analytics-definitions)
10. [Platform settings](#10-platform-settings)
11. [Endpoints, route generation and Insomnia](#11-endpoints-route-generation-and-insomnia)
12. [Decisions to confirm](#12-decisions-to-confirm)

---

## 1. Architecture

```
src/
  app/api/v1/**/route.ts     GENERATED from scripts/routes/manifest.mjs – one line per method, no logic
  middleware/routes.ts        publicRoute / optionalRoute / authedRoute / vendorRoute / adminRoute wrappers
                              (auth, permissions, vendor workspace, rate limits, error handling, request id)
  proxy.ts                    CORS + security headers (Next 16 "proxy", formerly middleware)
  config/env.ts               every environment variable, typed, with defaults
  database/                   DataSource (no entities: services use raw SQL), CLI data source
  migrations/                 1810000000000-InitialSchema.ts (38 tables, constraints, triggers)
  lib/
    errors/                   CustomAppError, CHL_E error code registry, Errors.* helpers, handleError
    http/                     respond.* (CHL_S codes), pagination, request body limits, CSV
    validation/               Validator (strings auto-formatted, Ghana phones, money, dates)
    paystack/                 client, transactions, subaccounts, banks, refunds, webhook signature
    storage/                  sharp → WebP, R2 / local disk adapters, delete queue
    sms/ email/ push/         providers (mNotify, Brevo/SMTP, Web Push)
    notifications/            notify() = in-app + push outbox + SMS outbox in ONE transaction; dispatchers
    auth/                     permissions + roles catalogue, actor loading (1 query), JWT
    audit/                    audit action registry, writeAuditLog
    money/                    pesewa helpers, commission maths
  modules/<feature>/          <feature>.service.ts (business logic + SQL) and <feature>.controller.ts (validation → service → respond)
scripts/
  db/migrate.ts  seeds/  routes/ (manifest, route + Insomnia generators)  push/  security/
```

Principles: controllers only validate and shape responses; services own transactions; every state change that matters writes an audit row; outboxes (SMS, push) are written inside the business transaction and sent after commit, so a crash never loses or duplicates a message.

Money is stored as **integer pesewas** everywhere in the database. The API accepts and returns amounts as **GHS strings with two decimals** (`"45.00"`), fields ending in `Ghs`.

## 2. Getting started

Requirements: Node.js 20+ (22 recommended), PostgreSQL 15+ (Neon), npm.

```bash
npm install
cp .env.example .env            # fill it in – every variable is explained in the file
npm run keys:data               # → DATA_ENCRYPTION_KEY
npm run push:keys               # → VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
npm run db:migrate              # use the DIRECT (non-pooled) Neon URL for db:* and seed*
npm run seed                    # permissions, administrator roles, starter food categories (idempotent)
npm run seed:admin              # interactive: the first SUPER_ADMIN (email + strong password)
npm run dev                     # http://localhost:3000/api/v1/health
```

Required for a working system: `DATABASE_URL`, `JWT_ACCESS_SECRET` (≥ 32 chars), `CRON_SECRET` (≥ 24 chars), `DATA_ENCRYPTION_KEY`, `PAYSTACK_SECRET_KEY`, VAPID keys. For local work `SMS_PROVIDER=console`, `EMAIL_PROVIDER=console` and `STORAGE_DRIVER=local` print SMS/email to the log and keep uploads in `public/uploads`; production refuses the console providers.

**Paystack dashboard:** set the webhook URL to `https://<api-host>/api/v1/webhooks/paystack` and the callback/return page of the web app to call `GET /api/v1/payments/{reference}`.

**Scheduler:** call `POST /api/v1/cron/tick` every minute or two with `Authorization: Bearer <CRON_SECRET>` (see [§8](#8-background-jobs)).

First-run checklist (use a Neon branch and Paystack **test** keys):
1. `GET /health` → 200. Log in as the seeded admin (`POST /auth/login` with `identifier` = email).
2. Register a customer (`POST /auth/register`), read the code from the log, `POST /auth/verify-phone`.
3. With that account read `GET /policies/vendor-refund`, then `POST /vendor/apply` (Ghana Card, payout MoMo number, `acceptRefundPolicy: true` and the policy `refundPolicyVersion`), add hours, a zone, a meal with a photo.
4. As admin `POST /admin/vendors/{id}/approve` → the Paystack subaccount is created; `payout.status` becomes `ACTIVE`.
5. Register a second customer, `POST /orders` (SELF), open `payment.authorizationUrl`, pay with a Paystack test card.
6. Watch the webhook mark it paid and the vendor get notified. Accept → preparing → ready → send out with the delivery guy's name and phone → mark delivered (or, for pickup, complete with the customer's 2-digit collection code).
7. Try a Pay for Me link and a community request, then a cancellation and confirm the refund.

## 3. Roles and access

| Who | How they get access | What they can do |
|---|---|---|
| Customer | any ACTIVE account with a verified phone | browse, order, Pay for Me, community, notifications |
| Vendor owner | applies with `POST /vendor/apply` (becomes `vendor_members.role = OWNER`) | everything in the vendor workspace incl. payout, staff, hours, zones, profile |
| Vendor staff | added by the owner by phone | menu, availability, orders (not payout, staff, zones, profile) |
| Administrator | invited with `POST /admin/admins` (activation email) or `npm run seed:admin` | by permission (below) |

One person can be a customer, a vendor member and an administrator at the same time. A user in several vendors sends `X-Vendor-Id` on vendor endpoints.

Administrator roles (seeded, editable in `src/lib/auth/permissions.ts` then `npm run seed`): **SUPER_ADMIN** (everything), **OPERATIONS_ADMIN** (all but staff and settings), **FINANCE** (payments, refunds, balances, reports), **SUPPORT** (read-only + order help and community moderation). The last active super administrator cannot be deactivated or demoted.

Sign-in: customers and vendors use **Ghana phone + password** (phone verified by SMS code); administrators use **email + password** (strong password policy). Access tokens are 15-minute JWTs; refresh tokens rotate and reuse is detected (all sessions revoked).

## 4. API conventions

- Base URL `/api/v1`. JSON in and out; uploads are `multipart/form-data` with the file in the field `image` (JPEG, PNG, WebP, GIF or AVIF, max 5 MB; always converted to WebP. iPhone HEIC is refused with a clear message).
- Success: `{ success: true, code: "CHL_S2000", message, data, meta? }`. Lists include `meta: { page, limit, total, totalPages }` (`?page=&limit=`, max 100).
- Errors: `{ success: false, code: "CHL_E…", label, key, message, details?: [{ field, message }], requestId }` with the proper HTTP status. The full registry is `src/lib/errors/errorCodes.ts`.
- Every response carries `X-Request-Id`. 429 responses carry `Retry-After`.
- Phone numbers are accepted in any common Ghana format (`024…`, `+233…`, `233…`) and returned as `+233…`.
- Dates are ISO-8601 UTC (Ghana is UTC+0 all year).

## 5. Business rules

**Vendors.** Statuses: `PENDING_REVIEW → VERIFIED | CHANGES_REQUESTED | REJECTED`, `VERIFIED ↔ SUSPENDED`. A vendor can build its menu while pending. It appears in the marketplace and can receive orders only when **VERIFIED and payout ACTIVE**. Store state = verified + not manually closed + (manually open, or within opening hours, or no hours set) + accepting orders. Ghana Card and payout account numbers are encrypted (AES-GCM, `DATA_ENCRYPTION_KEY`); only the last 4 digits are ever returned.

**Vendor refund policy.** Applying requires `acceptRefundPolicy: true` and the `refundPolicyVersion` the applicant was shown (`GET /policies/vendor-refund`); a stale version gets 409 `POLICY_VERSION_OUTDATED` and the app reloads the text. Each acceptance is stored in `policy_acceptances` (vendor, user, version, time, IP, browser). Published versions can never be edited (database trigger): an administrator with SETTINGS_MANAGE publishes a new version (`POST /admin/policies/vendor-refund`), vendor owners are notified, and `GET /vendor` shows `refundPolicy.needsAcceptance` until they accept (`POST /vendor/refund-policy/accept`); their store keeps working meanwhile. An administrator cannot approve a vendor whose owner never accepted a version (409 `REFUND_POLICY_NOT_ACCEPTED`): ask for changes, the owner accepts while resubmitting. Version 1 is published by the migration; have it reviewed by a lawyer before launch.

**Security hardening (review of December 2026).**
- **Visitor IP:** the web app signs the real visitor IP (`x-choolink-client-ip`, `-ts`, `-sig` = HMAC-SHA256 of `"<ip>.<ts>"` with `BFF_CLIENT_IP_SECRET`). The API trusts it only with a valid signature from the last 2 minutes, so rate limits apply per visitor, not to the whole site.
- **Refunds are sent once:** `send_started_at` is written before calling Paystack. A retry checks Paystack's refunds for the transaction (matched by our id in `merchant_note`) before sending again.
- **E-mail must be confirmed** (link valid 48 hours, `POST /auth/verify-email`) before it can be used to sign in or receive security notices. An unconfirmed address can be claimed by its real owner, and sign-ups never confirmed by SMS are closed after 7 days.
- **Phone change** needs the current password; the old number gets an SMS and other devices are signed out.
- **SMS codes:** at most 5 per number per hour and 10 per day, enforced in the database.
- **Payout account changes** on a live store need the password and wait for an administrator (`POST /admin/vendors/{id}/payout-change`). Payouts keep going to the old account; owners are told by app, SMS and e-mail.
- **Staff are invited, not added:** they must accept. The answer never reveals whether a number has an account.
- **Payments:** a guest never gets another guest's payment page, and one visitor can hold only one community request at a time.
- **SMS:** links that are not ChooLink's own are removed from SMS text. Invisible and control characters are stripped from text fields.

**New-order alerts to vendors.** Every new paid order goes to all store members in the app and as a high-priority push (data includes `sound: "new-order"`). On the last tick before an order would time out (within `CRON_INTERVAL_MINUTES` of the deadline, at least 2 minutes, and not when under 30 seconds are left), a second "still waiting" push goes out once (`VENDOR_ORDER_REMINDER`, sent by the `acceptance-timeout` job). Set `CRON_INTERVAL_MINUTES` to how often your scheduler really calls the tick (default 10), or the reminder lands too early or too late. SMS for new orders is sent only when all three allow it: the platform setting `notifications.vendor_new_order_sms`, the store owner (`PATCH /vendor/notification-settings` `{ newOrderSms }`, on by default), and administrators (`PATCH /admin/vendors/{id}/order-sms` `{ blocked, reason }`; the owner is told).

**Money vendors owe after refunds.** A refund of an order whose vendor share Paystack had already paid out becomes a debt (`VENDOR_RECOVERY_DUE`). It is taken back automatically from the vendor's next payments, and the owners are told each time (in-app, push). `vendors.debt_since` marks when they started owing. The store is **paused for new orders** (customers just see "paused") while it owes at least `vendor_debt.limit_ghs` (default GH₵100, 0 = off) or still owes `vendor_debt.repay_days` after `debt_since` (default 7). The `vendor-debt` job re-checks every owing vendor, reminds owners every 3 days (in-app, push, SMS, e-mail, with `vendor_debt.repay_instructions`), and e-mails admins when stores get paused. An admin records money paid back by hand (`POST /admin/vendors/{id}/recovery-payments`); the store reopens by itself once it is below the limit and not overdue. Vendors see everything at `GET /vendor/balance`; admins at `GET /admin/vendor-balances?onHold=true|overdue=true`. Vendors cannot close their store themselves, so nobody can leave while owing; a debt remains owed if a vendor stops selling (policy v2, section 5).

**When a refund really becomes a debt (policy v3).** Paystack takes a refund back out of the vendor's and ChooLink's *next payouts* itself. So when a refund completes, the API reads Paystack's refund record (`fully_deducted`, `deducted_amount`; `deducted_amount` is the total across both sides): *fully deducted* → the vendor owes nothing; *not fully* → the vendor owes only the missing part (refund − deducted), never more than their own share; *Paystack gave no answer* → nobody is charged, an admin is alerted (`refund-review:{id}`), and the `paystack-sync` job decides it as soon as Paystack answers (never twice). A refund paid by hand (`completed-manually`) took nothing from payouts, so the vendor's share is owed. Money that an earlier debt repayment had taken from the payment (`recovery`) is always owed again. Stored on the refund: `paystack_deducted_pesewas`, `paystack_fully_deducted`, `debt_status` (NONE | CHARGED | NEEDS_REVIEW), `debt_pesewas`, `debt_note`. An admin can forgive a debt with `POST /admin/vendors/{id}/waive-debt` (`{ amountGhs?, reason }`, omit the amount for all): a `VENDOR_RECOVERY_WAIVED` ledger entry, an audit entry, and a neutral notice to the vendor (not the repayment "thank you"). Test stores are flagged with `PATCH /admin/vendors/{id}/test-vendor` so their payout problems are not alerted. **Paystack returns an empty "transactions in this settlement" list for subaccount settlements** (real data: settlement 12841678, `total: 0`, also with `/transaction?settlement=`), so when that list is empty the sync works out the contents itself: the vendor's PAID payments of the day before the settlement date (or of every day since that subaccount's previous settlement, for weekends) are linked only if their vendor shares add up to the settlement's total to the pesewa. Otherwise nothing is linked and it is retried (given up after 14 days; the vendor-fee decision then goes to review, nobody is charged).

**Images (kept small to save storage).** A vendor has two images: the **logo** and the storefront **cover photo**. The logo is also the vendor owner's profile picture: owners cannot upload a personal photo, and applying to sell erases any earlier one. Customers and staff keep their own profile photo. Every upload is converted to WebP.

**Menu.** Meals have up to 3 photos. Each photo is stored as exactly ONE object in storage (max 1200px WebP, ~180 KB), and `url` and `cardUrl` in the API point to the same file. Uploading the same photo to the same meal again returns the existing one (idempotent, sha256 `content_hash`), and the limit is enforced under a per-meal lock. Replaced or removed images are erased through the retrying `storage_delete_queue`. Migration 0011 collapses old two-copy photos and queues the redundant small copies for deletion, optional extras (add-ons with a max quantity), availability toggles. Editing extras archives removed ones so past orders keep their snapshot. Prices are snapshotted into the order at checkout.
  - **Extras have unique names per meal** (case-insensitive: "Egg" and "egg" clash), and **each extra has 1 to 3 price options** (`options: [{ label, priceGhs, isAvailable? }]`): one "Chicken" extra with "Drumstick GH₵10" and "Breast GH₵15" instead of two extras. A label is required when there is more than one option and must be unique within the extra; with a single option it is optional and the extra behaves as before. Sending `priceGhs` on an extra (the older way) sets the price of an extra with one price and still works; it is refused for an extra that has several (send `options`). Leaving `options` out of an existing extra keeps its prices. Options with an id are updated, new ones added, options left out archived (past orders keep their snapshot). An extra's `priceGhs` in menu responses is its lowest price (`hasPriceOptions` says when to show "from"). `PATCH /vendor/meals/{id}/extras/{extraId}/options/{optionId}/availability` sells out one price without touching the others. The limits are enforced by the database too (unique names and labels, at most 3 active options).
  - **Ordering an extra with several prices:** the cart sends `{ extraId, optionId, quantity }`. `optionId` may be left out only when the extra has one price. The same extra may be added with different options (1 Drumstick + 1 Breast); `maxQuantity` counts all of them together. Orders store the extra name, the option id and the option label at order time (`extras[].optionId`, `optionLabel`, `displayName` such as "Extra Chicken (Breast)" in quotes, order detail and the Pay for Me page).

**Cart and checkout.** One vendor per order. The server re-prices every cart (`POST /orders/quote` shows the result without creating anything) and refuses unavailable meals/extras, closed stores, wrong fulfilment, zones below their minimum order.

**Order lifecycle.**
```
AWAITING_PAYMENT ──paid──► AWAITING_ACCEPTANCE ──accept──► ACCEPTED ─► PREPARING ─► READY ─┬─(pickup) complete with code ─► COMPLETED
      │ expires                 │ reject / timeout                                         └─► OUT_FOR_DELIVERY ─► COMPLETED
      ▼                         ▼ (refund)                                                         │ failed attempt ▲ redispatch
   EXPIRED                   REJECTED            CANCELLED (customer before acceptance, vendor, admin – refund when paid)
```
- The vendor has `orders.acceptance_minutes` (default **10**) to accept; after that the order is rejected and refunded automatically. It ends as `REJECTED` like a vendor rejection (same refund rules), but order objects carry `rejectionKind` (`TIMEOUT` or `VENDOR`), `timedOut` and `statusLabel` (`"Time up"` for a time-out, otherwise `null`) so screens can say **Time up** instead of Rejected.
- Unpaid SELF orders expire after `orders.unpaid_expiry_minutes` (30); Pay for Me after `pay_for_me.expiry_minutes` (60); community after `community.expiry_hours` (24).
- After acceptance the customer can only *request* cancellation; the vendor approves (refund) or declines.
- **Notification delivery (SMS and push).** Every message is first written to a database outbox in the same transaction as the business change (nothing is lost if the server dies), then sent right after commit through Next's `after()` so the send survives the end of the HTTP response, and again by the cron tick as a safety net. Workers claim small chunks (20 push, 10 SMS) with `FOR UPDATE SKIP LOCKED`, so parallel workers never send a row twice, rows are marked SENDING only when about to be sent (the stuck-row reaper can never duplicate a message that is merely waiting), and each chunk is re-ranked so high-urgency messages (order accepted, ready, new order for the vendor, OTP codes) go first. First retry after 5 seconds, then 30 s, 2 min, 10 min, 30 min (a Retry-After from the push service wins). Push payloads are trimmed to stay under the 4 KB web-push limit. A dead device is deactivated, never retried forever.
- **Daily order numbers.** When a vendor accepts an order it gets a short number for that vendor and business day (`orderNumber`, "01", "02", ...; the day is the Africa/Accra calendar day and the sequence restarts at 01 each day). It is taken in the same transaction and row lock as the acceptance from `vendor_daily_order_counters` (one atomic upsert), so parallel accepts never share a number, a refused or rolled-back accept never uses one up, repeated accepts cannot assign a second one, and a number never changes (unique index on vendor, day, number as the backstop). The long reference (`code`, CL-XXXXXX) and the collection code are unchanged and still returned. Orders accepted before this feature have `orderNumber: null` and receive a number when the vendor next prepares, readies or dispatches them. The number is in the in-app "accepted" notification, the pickup "ready" SMS (one GSM-7 segment: `Your order is READY at {vendor}. Order number: 06 Collection code: 64 Tell the vendor your order number and provide your code when collecting.`; the vendor name is converted to GSM-7 and shortened if needed so the number and code are never cut), delivery messages, the order timeline note and the audit log (summary and `newValues`: reference, orderNumber). Vendors search with `GET /vendor/orders?q=` (digits up to 4 = the daily number, anything else = reference, name on the order or meal) and filter by business day with `date=YYYY-MM-DD`. `POST /vendor/orders/{id}/complete` accepts an optional `orderNumber`; if it does not match the order, the request is refused with `order_number_mismatch` and no wrong-code attempt is counted. Delivery orders carry the number too but are completed as before (delivery guy link, vendor or buyer confirmation), they have no code.
- **Pickup:** the customer gets a **2-digit collection code** once paid (in the app and by SMS when the order is ready) and gives it to the vendor, who enters it to complete the order. After `orders.handover_max_attempts` wrong codes (3) it locks and an administrator must resolve it.
- **Delivery:** no code. The vendor sends the order out with the **delivery guy's name and phone (required)**. The buyer gets those by SMS; the delivery guy gets the buyer's name, phone and directions by SMS with a link (valid 6 hours, no account needed). The order is completed when the delivery guy taps "Delivered" on that link, the vendor marks it delivered, or the buyer confirms they received it.

**Pay for Me.** The customer creates the order with `paymentMode: PAY_FOR_ME` and shares the returned link. The payer opens `/pay/{token}` (no account needed), pays, and both are notified. The link token is stored hashed (and encrypted for re-display to the owner).

**Community requests.** `paymentMode: COMMUNITY` posts the order to the public feed (account at least `community.min_account_age_hours` old, max `community.max_open_per_user` open). Single payer: while someone is on the payment page the request is reserved for `community.reservation_minutes` (15) so two people never pay for the same meal; a second successful charge is refunded automatically anyway. Reports from `community.report_hide_threshold` (3) different people hide the request until an administrator reviews it. The recipient can send a thank-you message to the payer.

## 6. Payments, split and refunds

- Every charge is a Paystack **split payment**: `subaccount` = the vendor's subaccount, `transaction_charge` = ChooLink's commission (+ any recovery, below), `bearer: "account"` (ChooLink's main account pays the Paystack fee out of its share). The vendor's share settles to the vendor directly from Paystack.
- **Who pays the Paystack fee** (platform settings, changed by administrators):
  - `payments.paystack_fee_payer` = `PLATFORM` (default): the payer is charged exactly the order total (GH₵10.00 stays GH₵10.00) and ChooLink bears Paystack's fee.
  - `payments.paystack_fee_payer` = `CUSTOMER`: the payer is charged the order total **plus** `payments.customer_fee_percent` of it (default 1.95, any value from 0 to 20, up to 2 decimals), rounded half up to the pesewa: GH₵10.00 at 1.95% is charged GH₵10.20. The percentage is ChooLink's own; it is not tied to what Paystack takes.
  - The fee is calculated on the **order total** (food + delivery) and is ChooLink's alone: it is added to `transaction_charge`, so the vendor's share (and the order total, commission and vendor earnings) are identical in both modes.
  - It is worked out inside the payment-start transaction from the settings in force at that moment and stored on the payment (`service_fee_pesewas`, `service_fee_bps`); `payments.amount_pesewas` is what Paystack charges (total + fee), and that is what verify-on-return, the webhook and the reconcile job check. A payment page already open keeps the amount it was opened with when the setting changes.
  - Shown to the payer as `serviceFeeGhs`, `serviceFeePercent` (null when there is no fee) and `payableTotalGhs`: in `POST /orders/quote`, the order detail (customer and admin), the Pay for Me page (`order`), the community request detail, and the payment objects (`amountGhs` = charged in total, `orderAmountGhs`, `serviceFeeGhs`). Vendors never see it.
  - Refunds give back everything the payer was charged, service fee included. The fee part is ChooLink's (`SERVICE_FEE_REVERSED`); the vendor never owes any of it. Paystack does not return its own fee on a refund, so ChooLink bears it, as when it pays the fee itself.
  - **Who bears Paystack's fee on a refund** (`refunds.customer_fee_policy`; Paystack never returns its own fee; whole-payment refunds only; food and delivery are always refunded in full). `AUTO` (default, "whoever caused it pays"): customer cancelled → the customer keeps no more than Paystack's real fee on that payment (ledger `PROVIDER_FEE`, else 1.95%), out of the fee they paid (`refunds.fee_kept_pesewas`); vendor caused it (rejected, cancelled, no answer in time) → the customer gets everything and the vendor bears Paystack's cost (`refunds.vendor_fee_pesewas`, capped at their share), charged by `paystack-sync` only for the part Paystack did NOT already take from their payout (settlement deductions − the vendor's refunded shares = extra Paystack took; if it cannot be read, e.g. the refund came after that payout was created, nothing is charged, status `REVIEW`, admin alerted); an administrator's decision → ChooLink bears it. `FULL`: ChooLink always bears it. `KEEP_PAYSTACK_COST` / `KEEP_FEE`: the customer always bears it. The payer is told when a processing fee is not refundable; the vendor sees the charge in their balance history (note "Paystack fee on a refund the store caused"). Untested against live Paystack: how Paystack splits a partial refund between ChooLink's and the vendor's payout; do one real GH₵2 test refund.
- **Commission** = `commission.rate_percent` (typed as a percentage: 10 = 10%) of the **food subtotal**, at least `commission.min_ghs` (in cedis), never more than the subtotal. **Delivery fees go to the vendor in full.** A vendor-specific rate (also a percentage) can be set by an administrator; it applies to new orders only.
- Payment is confirmed by the webhook (`charge.success`, signature verified) **and** by verify-on-return (`GET /payments/{reference}`); both are idempotent. A reconcile job re-checks pending payments. Amount, currency and subaccount are verified before an order is marked paid.
- **One paid payment per order** (database unique index). A second successful charge is recorded as a duplicate and refunded automatically.
- **Refunds** (vendor rejects, acceptance time-out, cancellations, admin cancel, extra payment):
  - Life: `PENDING_APPROVAL` → admin approves (`POST /admin/refunds/{id}/approve`) → `REQUESTED` → `PROCESSING` (Paystack accepted) → `COMPLETED`. Sending problems end in `NEEDS_ATTENTION`: retry, or record a refund paid by hand (`completed-manually`, also allowed while waiting for approval). A refund already sent to Paystack can only be marked as paid by hand if Paystack reports its refund as `failed` (or has none): if Paystack still holds or finished one, or cannot be asked, it is refused, so the customer is never refunded twice. If Paystack's refund record shows a different amount than ours, the refund is still booked but every payments administrator is alerted (in-app and e-mail). A `refund.processed` webhook that arrives before we saved Paystack's refund id is matched when it is unambiguous (one sent refund of that payment without an id). Set `refunds.require_approval` to `false` to skip approval and send automatically.
  - On creation, **admins with PAYMENTS_MANAGE** (super admins included) get an in-app "needs attention" alert, a push (high urgency) and an e-mail with a link to `/admin/refunds/{id}`. The **payer** (registered or guest) gets in-app + push, an SMS to the phone they paid with and an e-mail (when not a guest address) saying why, how much, and that the ChooLink team will refund it within `refunds.working_days` working days (Mon–Fri, default 3); the date is stored as `due_by`. A customer who paid for their own order gets this inside the "order rejected/cancelled" message, so they are not told twice.
  - The `refunds` job sends any e-mails missed after a restart, and once a day reminds admins (in-app, push, e-mail) of open refunds due within a day or already late. Failed refunds alert admins at once by e-mail too.
  - `GET /admin/refunds/summary` gives the badge counts (to approve, failed, late, due soon); `GET /admin/refunds?open=true` / `?overdue=true` the queues.
- **Reviews.** One review per COMPLETED order (`PUT /orders/{id}/review { rating 1-5, comment? }`), written by the customer who placed it, within `reviews.window_days` (14) of completion, never by a member of the store. The customer may change it for `reviews.edit_hours` (24) until the store replies; the store's owner may write one public reply (`reviews.vendor_replies`); an administrator may hide a review (reason required; it stays on record and leaves the numbers, `POST /admin/reviews/{id}/hide|unhide`). `vendors.rating_count/rating_sum` count visible reviews only and are recomputed under a lock on the vendor row (lock order everywhere: order, vendor, review; a deadlock between parallel reviews of one store was found and fixed by the tests). The public star average (`rating { average, count }` on meal cards, vendor lists, storefront and meal page) is shown only from `reviews.min_to_show` (3) visible reviews; the store itself always sees the true average (`GET /vendor/reviews`). The order detail returns `review { enabled, canReview, canEdit, review }`. `reviews.enabled = false` refuses new reviews and hides every rating and review (nothing is deleted). `marketplace.rating_lift` (0 = off, default) lets ratings move a vendor inside each round of the fair mix (only vendors with enough reviews). Public list: `GET /marketplace/vendors/{slug}/reviews` (`meta.summary` has the distribution). Reviewer names are shown as "Ama M.".
- **Vendor reliability.** From real paid orders in the last `vendors.reliability_window_days` (30): an order goes through unless the vendor made it fail (no answer in time, rejected, cancelled by the vendor; customer cancels and admin decisions never count). Returned with accept and prep speed by `GET /vendor/reliability`, `GET /admin/vendors/{id}/reliability` and `GET /admin/reliability` (`?below=true`). Judged only from `vendors.reliability_min_orders` (10) orders. The `vendor-reliability` cron job (runs the check at most twice a day) alerts administrators once per vendor per week when a vendor is under `vendors.reliability_min_percent` (85%), never for test vendors, and tells the vendor too if `vendors.reliability_notify_vendor` is on. Switch off with `vendors.reliability_alerts`.
- **Favourites.** `PUT|DELETE /favourites/meals/{id}` and `/favourites/vendors/{id}` (saving twice is one favourite; removing twice is fine), `GET /favourites/ids` (to paint hearts on cards), `GET /favourites/meals|vendors` (paged; archived meals and non-selling vendors are hidden but stay saved). Only live meals and selling vendors can be saved. The limit `favourites.max_per_user` (200) is checked under a per-customer lock, so parallel taps cannot pass it. `favourites.enabled` off refuses saving and empties the lists.
- **Order again.** `POST /orders/{id}/reorder` (owner only) creates nothing. It rebuilds the cart from the CURRENT menu and prices (same pricing code as quote and order), drops meals/extras/prices that no longer exist (`removed`, `changes`), flags price changes (`priceChange` UP/DOWN with `previousUnitTotalGhs`), keeps sold-out meals flagged and sets `canCheckout:false` until fixed, and asks for a delivery area again if the old one is gone (`needsDeliveryArea`). The returned `cart` goes straight into `POST /orders/quote`. Switch off with `reorder.enabled`.
- **Share links.** `GET /share/vendors/{slug}` and `GET /share/meals/{id}` return a stable short link `FRONTEND_URL/s/{code}`, share text and a WhatsApp link (a link is created once per store/meal, parallel requests give one code). `GET /s/{code}` (public) resolves it to the store/meal plus a preview (title, description, image); `?count=1` counts one click per visitor per link per hour. `GET /vendor/share` shows the store link, clicks and top meal links. `sharing.enabled` off stops new links; existing links keep opening.
- **Vendor deals (slow-day price).** A vendor puts a meal, several meals or the whole store on a temporary lower price: `POST /vendor/deals { mealIds[] | allMeals:true, dealPriceGhs (one meal) | percentOff, startsAt?, endsAt, days? (1=Mon..7=Sun), dailyFrom?/dailyTo? (HH:MM, Ghana time), maxPortions? }`, `GET /vendor/deals?scope=current|past|all`, `POST /vendor/deals/stop { dealIds[] | groupId | all:true }`. **The vendor carries the whole discount; ChooLink pays none of it.** An order just records the price it was sold at (`order_items.unit_price_pesewas`) plus the regular price (`regular_unit_pesewas`, for "was"), so commission (worked out on what the customer paid), payouts, refunds and the ledger need no special case; a refund returns what was paid. One deal per meal at a time; a deal is not edited (stop it, start a new one). `live_meal_deals` (SQL view) is the single definition of "on right now": active, inside its dates, weekday and hours, portions left, still cheaper than the meal's menu price, and `deals.enabled`. Pricing (`priceCart`, used by quote, order, edit and reorder) and every public list read it, so what the customer sees is what they pay. Public meal cards, storefront and meal page: `priceGhs` is always the price to pay now; `regularPriceGhs` and `deal { percentOff, endsAt, portionsLeft }` appear only while a deal is on; the price filter and price sort use the deal price. Optional portion cap: portions are reserved atomically when the order is created (a line is never split between two prices; if too few are left the line is at the regular price with `dealNote`; a race at order time answers 409 `deal_changed`), and given back when an unpaid order is cancelled, expires or is edited; paid orders keep their portions. Rules from settings: `deals.enabled` (off = every deal stops applying at once, nothing is deleted), `deals.min_discount_percent` (5), `deals.max_discount_percent` (70), `deals.max_days` (60). Percent deals are worked out per meal and rounded to the nearest GH₵0.10 (else the pesewa), inside the min/max. These settings send no e-mail. **Deals v2:** a deal is a named container (`deal_groups`) of per-meal rows. `GET /vendor/deals` lists deals (one row per deal), `GET /vendor/deals/{id}` shows its meals, `PATCH /vendor/deals/{id}` edits (not started: anything; running: only cheaper, limit never below sold, `startsAt` locked; finished: 409), `POST /vendor/deals/{id}/rerun` copies a deal at new dates, `POST /vendor/deals/stop` stops a deal, single meals or all. No delete or hide: stopped deals stay listed. Two deals may share a meal only if they can never be on together (date ranges, weekdays and hours are compared under the meal locks, in id order like orders); `live_meal_deals` returns one row per meal (the lowest price) so discounts can never add up or duplicate a meal. The `endsAt` customers see is when the price stops *now* (end of today's hours, or midnight before the first non-deal day, capped at the deal's end), not the end of the whole period.
- **Fair mix on the public food list.** `GET /marketplace/meals` (default "Recommended" order, also used by the home page's "available now") is built in rounds: round 1 is the best orderable meal of every active vendor, round 2 the second best of each, and so on, so no vendor can fill a page. Vendors are shuffled inside each round by a seed that is `(optional ?seed= from the app, else the visitor's IP) + the current time bucket`, so a visitor sees the same order while paging and it reshuffles every `marketplace.rotation_hours` (default 3). A vendor verified in the last `marketplace.new_vendor_days` (default 14, 0 = off) is pulled earlier inside each round, fading daily. Meals that cannot be ordered now (closed store, sold out) always come after those that can. Settings: `marketplace.ranking` (`FAIR_MIX` default, or `POPULARITY` = the old order), `marketplace.rotation_hours`, `marketplace.new_vendor_days`; changing them sends no e-mail. The `popular`, `newest`, price sorts and the single-vendor list (`vendorId`) are unchanged. The order can change once when the time bucket rolls over while someone is paging.
- **Audit log** (`audit_logs`) is append-only in the database too (no UPDATE/DELETE/TRUNCATE; the only change allowed is the database clearing the actor/vendor link when that user or vendor is deleted). The ledger and the audit log cannot be truncated.
- **Super-admin e-mails.** Every active super administrator is e-mailed (e-mail only) when a money setting (`commission.*`, `payments.*`, `refunds.*`, `vendor_debt.limit_ghs`, `vendor_debt.repay_days`) changes (with a stronger wording when `refunds.require_approval` is switched off), when a vendor's debt is waived, and when a repayment is recorded by hand. The e-mail names the administrator who did it.
- **Ledger** (`ledger_entries`, append-only, enforced by a trigger) records customer payment, commission, service fee paid by the customer / given back, vendor share, Paystack fee, refund, commission reversed, recovery due/deducted/settled. Analytics read from it.
- **Recovery:** when an order whose vendor share was already settled is refunded, the vendor's part of that refund becomes *recovery due*. It is deducted from the vendor's next payments (added to `transaction_charge`, capped at the vendor's share) or recorded by an admin when the vendor pays it back (`POST /admin/vendors/{id}/recovery-payments`). `GET /admin/vendor-balances` lists what is owed.

- **Vendor tools.** *Stock:* a meal may have `stockQuantity` (null = not counted). Portions are taken when an order is created (meals locked in id order, so no deadlocks), given back when an unpaid order is cancelled, expires or is edited, and 0 means sold out (`soldOutBySystem`); adding stock switches the meal back on, but a vendor's own sold-out switch is never undone by a restock. Alerts `VENDOR_LOW_STOCK` (sold out always; low once per restock, `menu.low_stock_threshold`). `menu.stock_tracking` off = counts ignored. *Closures:* `GET|POST /vendor/closures`, `DELETE /vendor/closures/{id}` (owner; date ranges, today to 90 days ahead, no overlaps); a closed store shows `closure {until, reason}` and cannot take orders (`CLOSED_HOLIDAY`). *Bulk edit:* `POST /vendor/meals/bulk` (available, sold out, archive, restore, move category, price percent, set/stop stock; skips are reported per meal). *Insights:* `GET /vendor/insights?range=` (best sellers, busiest hours/weekdays once there are 20 orders, repeat customers shown as "Efua B.", meals never sold, low stock).
- **Support cases.** `POST /orders/{id}/problems {kind, description}` on a paid order within `support.report_window_hours` (one open case per order, at most 3). The order detail has `support { canReport, reason, reportUntil, openCase, whatsapp }`. The store answers (`POST /vendor/support/cases/{id}/messages`, optional stance ACCEPTS/DISPUTES); an administrator decides with `POST /admin/support/cases/{id}/resolve {outcome: REFUND_FULL|REFUND_PARTIAL|NO_REFUND, amountGhs?, fault: VENDOR|PLATFORM, note}`. A refund is created in the same transaction that closes the case, through the normal refund flow (approval setting, Paystack, ledger, vendor debt); `fault` decides who bears Paystack's fee (VENDOR = vendor-initiated refund, PLATFORM = ChooLink's). A full refund is refused once part was refunded; while a refund is in flight the order cannot be reported again. WhatsApp: only a click-to-chat link (`support.whatsapp_number`); WhatsApp order updates need a provider and are not built.
- **Group (office) orders.** `POST /group-orders {vendorId, title, fulfilment, deliveryZoneId?, closesInMinutes?}` -> link `FRONTEND_URL/g/{code}`. People join (`POST /group-orders/join {code}`, login needed; `GET /group-orders/preview/{code}` is public), each sets their own meals (`PUT /group-orders/{id}/items`), the host places ONE order (`POST /group-orders/{id}/place`, paid by the host: SELF or Pay for Me). The host's group is locked and its items read, priced and turned into the order in one transaction (`OrderService.create(..., {groupId})`), so a join, edit, cancel or second tap can never slip in. Each order line carries `forName` ("Kofi M.") for the store. The group page shows each person's meals, a delivery share split to the pesewa (shares always add up to the order total) and, for the host, `canPlace` + `placeBlockers`. Closing time ends editing and placing (no extension; start a new group). Limits: `group_orders.max_people` (20), `.max_hours` (6), `.max_qty_per_person` (10), 5 open groups per host. By design ChooLink deals only with the host: the host is the customer on the order, pays it, and receives any refund or support case. The per-person amounts are only a guide for the host; ChooLink does not collect, track or enforce them, and there will be no split payments.

## 7. Notifications (always on)


**Order notifications and read state.** `POST /vendor/orders/{id}/notifications/read` (optional body `{snapshotAt}`) marks the calling vendor member's unread in-app notifications about that order (url `/vendor/orders/{id}`) as read, only those created up to `snapshotAt` (default now), so alerts that arrive after the screen was loaded stay unread. Other orders, stores and people are untouched, rows stay in history, the call is repeatable, another store's order is a 404. It returns `{ids, count, unread}`. Phone pushes are dismissed by the frontend (service worker) using the push `tag`.
There is **no switch**: notifications cannot be turned off by `.env`. Every event calls `notify()` inside its transaction, which writes:
- an **in-app** notification per recipient (`GET /notifications`),
- **push** messages to each of the recipient's registered browsers (Web Push, VAPID),
- **SMS** for events that matter when the app is closed (new paid order for the vendor, order rejected/cancelled/timed out, ready for pickup, out for delivery, failed delivery attempt, refund completed, meal paid by someone else, vendor review decisions, OTP codes).

After commit the dispatchers send them; the cron jobs retry failures (back-off, `FOR UPDATE SKIP LOCKED`, safe on several instances). If the VAPID keys are missing, push messages are still queued and `GET /admin/push/health` reports `MISCONFIGURED` – in-app and SMS keep working. Low mNotify credit emails all administrators.

## 7a. Messages from administrators

Permission `admin.messages.send` (super and operations administrators; run `npm run db:migrate`, migration 0025). Screen flow: pick audience groups (**Administrators / Vendors / Customers**, each **all** or **search and select**), channels (**email / SMS / push**), kind, write per-channel content, preview, confirm, send.

- **Who.** Administrator = active account with an active role. Vendor = store owner (optionally staff too); "all vendors" means chosen store statuses (default VERIFIED) and never test stores; hand-picked stores always work. Customer = active account that is neither administrator nor store staff. A person in several groups is one recipient. Only active, undeleted accounts.
- **Reachability.** Email needs a confirmed address; SMS a confirmed Ghana number (administrator numbers count as confirmed); promotional messages skip people who opted out (account setting, or the unsubscribe link in every promotional email). The preview shows who is skipped and why. Service messages ignore opt-outs.
- **Push** = an in-app notice for everyone plus a phone/browser notification for each registered device.
- **Safety rails.** Platform settings `messages.enabled` (kill switch), `messages.max_recipients` (5000), `messages.sms_max_recipients` (1000), `messages.allow_promotional_sms` (off: nobody can opt out of an SMS). Create refuses if the audience changed from what the administrator confirmed (`expectedRecipients`), if the same admin sent the same message to the same audience in the last 10 minutes, or if nobody can be reached. A request is idempotent on `idempotencyKey`. Links in email, SMS and push may only point to ChooLink's own site; SMS is limited to 4 parts.
- **Delivery.** `message_deliveries` is the queue and the report (one row per person per channel). Rows are claimed with `FOR UPDATE SKIP LOCKED`, sent outside any transaction, and re-checked right before sending (cancelled, account closed, opted out, contact changed, no longer confirmed => skipped). Failures: *permanent* (bad address) never retried; *transient* (rate limit, outage) retried with back-off up to 5 tries; *unknown* (timeout; it may have gone out) never retried automatically, so nobody gets a duplicate, but an administrator can retry them on purpose (`retry-failed` with `includeUnknown`). A failing provider pauses its channel instead of burning everyone's attempts. A message not sent within 24 hours is dropped rather than arrive late. Cancel stops everything not yet sent and withdraws queued phone notifications. Retrying is allowed for 3 days.
- **Running it.** The request that creates a message starts the worker straight after the response and keeps it going; the `admin-messages` cron job is the safety net (and picks up after a restart). `POST /cron/admin-messages` runs it by hand.
- **Needs in production:** `FRONTEND_URL` set to the real public site (links and unsubscribe), `JWT_ACCESS_SECRET` (signs unsubscribe links), working email and SMS providers.
- **Limits worth knowing:** no personalisation placeholders; no `List-Unsubscribe` header (footer link only); "SENT" means the provider accepted it, not that it was read.

## 7b. Finance: revenue, expenses and approvals

**Figures** (`GET /admin/finance/summary`, `/admin/finance/monthly`, `/admin/overview`; permission `admin.finance.view`). They reuse the analytics money definitions, so every screen agrees. For this month, this year and all time (all time starts at `finance.tracking_from`, or the first paid order):

- *Total sales* = what customers paid for orders (items + delivery + service fees, minus refunds/reversals).
- *Vendors' share* = gross − commission. *ChooLink revenue* = commission + service fees (net of reversals) − Paystack costs.
- Identity checked by tests: total = vendors' share + ChooLink revenue + Paystack fees.
- *Net (remaining)* = ChooLink revenue − approved expenses (an approved reversal subtracts). Vendors' costs are never included. Pending, rejected, expired and cancelled expenses never count.
- Colour: GREEN at or above `finance.safety_threshold_ghs`, AMBER between 0 and the threshold, RED below 0.

**Expenses** (`admin.expenses.record` to record). Categories HOSTING, MESSAGING, MARKETING, SALARIES, SOFTWARE, LEGAL, TAX, EQUIPMENT, OTHER. Date cannot be in the future or before `finance.tracking_from`; amount up to GH₵1,000,000; a receipt photo (private, compressed, streamed through the API) is required above `expenses.receipt_required_above_ghs` (default GH₵200). Each create carries an `idempotencyKey`.

**Approval.** Only active super administrators other than the person who recorded it vote. Mode `ALL` (default) needs every eligible one; `MIN` needs `expenses.min_approvals` (never more than the eligible number). One rejection (with a note) rejects at once. Only votes of currently active super admins count. If the recorder is the only super administrator it is approved on the spot and flagged `selfApproved`. Pending expenses expire after `expenses.expiry_days`. Approved rows are never edited or deleted (database triggers refuse it); mistakes are corrected with a **reversal**, which needs approval too. Everything is in the audit log.

**Protected settings** `expenses.approval_mode`, `expenses.min_approvals`, `finance.tracking_from` change only through a request that a second super administrator approves (`GET /admin/settings/changes`, `POST .../{id}/approve|reject|cancel`); `PUT /admin/settings/{key}` answers `{pending: true, requestId}`. With only one super administrator they apply at once. Every change to a money setting also alerts the other super admins in the app (plus the existing e-mail).

**Admin overview** (`GET /admin/overview?period=`): headline figures, a "needs attention" list with links (refund approvals, failed refunds, stores owing, Paystack sync errors, expenses and setting changes awaiting your vote, vendor applications, open support cases, messages sending), and where the money stands. Items you lack permission for are left out.

Migration `0026` adds `expenses`, `expense_votes`, `setting_change_requests` and the two permissions (SUPER_ADMIN, OPERATIONS_ADMIN, FINANCE). Not built: recurring expenses, per-category budgets, CSV export.

---

## 8. Background jobs

`POST /api/v1/cron/tick` (Bearer `CRON_SECRET`) runs, in order, each under its own advisory lock (a slow run is skipped, never doubled) and reports each job separately:

| Job | What it does |
|---|---|
| `payments-reconcile` | re-verifies pending payments with Paystack (late webhooks, closed tabs) |
| `acceptance-timeout` | rejects + refunds paid orders not accepted in time |
| `expire-unpaid` | expires unpaid orders, Pay for Me links and community requests |
| `group-orders` | closes group orders whose time ran out unplaced and tells the people in them |
| `refunds` | sends missed refund e-mails, the daily due/late reminder to admins, then approved refunds to Paystack, and polls processing ones (never sends a refund waiting for approval) |
| `vendor-debt` | re-decides store pauses for money owed after refunds, reminds owing vendors every 3 days, e-mails admins when stores get paused |
| `vendor-reliability` | cron ticks, but the check itself runs at most twice a day: alerts administrators once per vendor per week about vendors under the reliability level (see Vendor reliability) |
| `paystack-sync` | every 15 min (throttled): copies Paystack's settlement list (main account and subaccounts) and the payments inside them into `paystack_settlements` / `paystack_settlement_payments`, decides refund debts Paystack had not answered yet, alerts admins once about payouts stuck > 3 working days, failed, or aimed at an inactive/unverified account (not for test stores). Read-only toward Paystack; on failure the last copy is kept and shown as old (`isStale`) |
| `sms-dispatch` / `push-dispatch` | sends the outboxes (also report `backlog`: rows due now and the age of the oldest, so a stalled queue is visible) |
| `admin-messages` | delivers administrator messages (see section 7a). One cheap query when nothing is sending; budget 20 s per tick |
| `finance` | expires expenses nobody decided (default 14 days), reminds the super admins who have not voted 3 days before, re-checks decisions when the set of super admins changed, expires stale setting-change requests (7 days). One cheap query when nothing is waiting |
| `storage-cleanup` | deletes replaced/removed images from storage |
| `purge` | old tokens, sessions, OTPs, per-person delivery rows of administrator messages older than 90 days, read notifications, OTP SMS text, view stats, dead push devices. Runs about once a day (the tick skips it if it ran in the last 23 hours; `POST /cron/purge` always runs it) and writes its audit row only when it removed something |

Run one job: `POST /api/v1/cron/{job}` (a job that throttles itself, like `purge`, runs anyway when called this way). Recommended schedule: every **1 minute** (acceptance time-outs are measured in minutes); the live system uses every 10 minutes (then set `CRON_INTERVAL_MINUTES=10`).

**Neon and the tick.** Every tick runs queries, and Neon (Free and Launch with scale-to-zero) stays awake for 5 minutes after the last query. A tick every 10 minutes therefore keeps the compute awake about half the time (about 91 CU-hours a month at 0.25 CU) before any customer traffic; a tick every 5 minutes or less keeps it awake all the time. Every job reads the database even when there is nothing to do (an idle tick is about 65 statements). How often the money jobs run is a business decision (how late may a payment check or an order time-out be?), not something to trim for cost alone.

## 9. Analytics definitions

All sales figures come from orders, payments and the ledger – nothing is estimated – on the cohort of orders paid in the period. Payout figures come from Paystack's own settlement data (kept up to date by `paystack-sync`).

| Figure | Definition |
|---|---|
| Gross sales | totals (food + delivery) of orders **paid** in the period **that stand**: rejected, timed-out, cancelled and expired orders count 0, refunded food is taken off (the customer fee never is); duplicates never count |
| Commission | ChooLink's commission on those standing sales (commission given back on refunds already taken off) |
| Refunds (dashboard) | the FOOD amount of paid orders that did not stand, shown separately, never including the customer fee (`refundedOrders` counts them) |
| Net earnings (vendor) | gross sales − commission |
| Paid out | what Paystack reports it paid to the vendor (settlement `success`, amount after deductions), from the synced copy; `settledToYourAccountGhs` / `settledToVendorsGhs` are the old names of it. `payouts` has pending, waiting, deductions and the extra Paystack fee, with `updatedAt` |
| Vendor share allocated (admin) | the vendor share written to the ledger when customers paid; NOT a payout |
| Platform revenue | commission kept + service fees paid by customers − service fees given back on refunds − Paystack fees (ChooLink's real income, not transaction value) |
| Best-selling / popular | needs at least 3 completed orders for the meal; "Trending" needs `marketplace.trending_min_orders` paid orders in 48 h, otherwise the section shows meals picked by ChooLink |

Periods: `?period=today|week|month|last30` (default `month`), or `?period=custom&from=…&to=…` (ISO, at most 366 days). CSV exports: vendor orders, all orders, commission by vendor.

## 10. Platform settings

Changed by administrators with `PUT /admin/settings/{key}` (validated, audited, cached 30 s). Public ones are returned by `GET /config`.

| Key | Default | Meaning |
|---|---|---|
| `commission.rate_percent` | 10 | commission on the food subtotal, as a percentage (10 = 10%, 7.5 allowed) |
| `commission.min_ghs` | 0 | minimum commission per order, in cedis |
| `payments.paystack_fee_payer` | PLATFORM | who pays the Paystack fee: `PLATFORM` (payer pays exactly the order total) or `CUSTOMER` (service fee added) |
| `payments.customer_fee_percent` | 1.95 | used only when the customer pays: percentage of the order total added to the charge (0–20, up to 2 decimals) |
| `refunds.customer_fee_policy` | AUTO | what happens to the customer-paid Paystack fee on a refund: `AUTO`, `FULL`, `KEEP_PAYSTACK_COST`, `KEEP_FEE` (section 6) |
| `orders.acceptance_minutes` | 10 | time a vendor has to accept |
| `orders.unpaid_expiry_minutes` | 30 | time to pay a SELF order |
| `orders.handover_max_attempts` | 3 | wrong 2-digit collection codes (pickup) before it locks |
| `orders.max_items` | 20 | lines per order |
| `pay_for_me.expiry_minutes` | 60 | Pay for Me link lifetime |
| `community.enabled` | true | community feed on/off |
| `community.expiry_hours` | 24 | community request lifetime |
| `community.max_open_per_user` | 1 | open requests per person |
| `community.min_account_age_hours` | 24 | account age before posting |
| `community.report_hide_threshold` | 3 | reports that auto-hide a request |
| `community.reservation_minutes` | 15 | payment reservation |
| `marketplace.trending_min_orders` | 5 | real data threshold for Trending |
| `support.contact_email` / `support.contact_phone` / `maintenance.banner` | – | shown in the app |

## 11. Endpoints, route generation and Insomnia

- The full endpoint list (199 endpoints) with access rules is in **[docs/API.md](docs/API.md)**.
- Routes are declared once in `scripts/routes/manifest.mjs`. After adding or changing one run `npm run routes:generate` (rewrites `src/app/api/v1/**/route.ts` and `docs/API.md`) and `npm run insomnia:generate`.
- `insomnia/ChooLink.insomnia.json` imports into Insomnia. Fill the Base Environment locally (phones, passwords, `cronSecret`) – it ships empty, never commit real credentials. Send the three Login requests; ids and tokens then chain automatically (vendor id, meal, extra, zone, order, payment reference, rider token, handover code…).

## 12. Decisions to confirm

These are implemented with sensible defaults and are easy to change (most are platform settings):

1. Commission 10% on food only, delivery fee to the vendor, Paystack fee borne by ChooLink (switchable: `payments.paystack_fee_payer` = `CUSTOMER` charges payers a service fee on top; the fee is a percentage of the order total with no gross-up, so to recover Paystack's full cost on the larger charge set it slightly above Paystack's rate, e.g. 1.99).
2. 10-minute acceptance window then automatic rejection + refund.
3. Pay for Me links valid 60 minutes; community requests 24 hours, **single payer** (no partial crowdfunding).
4. Guests can pay Pay for Me / community requests without an account.
5. Customer login phone + password with SMS OTP verification (no OTP-only login).
6. Recovery from vendors after refunds of settled orders: deducted from future payments. **Confirm with Paystack** that `transaction_charge` above the commission is allowed on your account and that refunds on split transactions behave as assumed (refund taken from the main account balance).
7. Delivery guy link valid 6 hours; delivery guys need no account. Pickup collection codes are 2 digits (guessable, so only 3 tries).
