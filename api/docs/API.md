# ChooLink API endpoints

Base URL: `/api/v1`. Generated from `scripts/routes/manifest.mjs`.

Vendor endpoints accept `X-Vendor-Id` when the user belongs to several vendors. *owner* = vendor owner only.

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/health` | none | Liveness and database check |
| GET | `/config` | none | App configuration for the web app (public settings, regions, feature availability) |
| GET | `/policies/vendor-refund` | none | Current vendor refund policy (title, summary, markdown body, version) |
| GET | `/policies/vendor-refund/{version}` | none | An earlier version of the vendor refund policy |
| POST | `/cron/tick` | none | Run all background jobs (Bearer CRON_SECRET) |
| POST | `/cron/{job}` | none | Run one background job (Bearer CRON_SECRET) |
| POST | `/unsubscribe` | none | Stop offers and news from the link in an email: {token}. No sign-in needed; repeating it is harmless |
| POST | `/webhooks/paystack` | none | Paystack webhook (signature verified) |
| POST | `/auth/register` | none | Create a customer account (phone + password); sends an SMS code |
| POST | `/auth/verify-phone` | none | Confirm the phone with the SMS code; signs in |
| POST | `/auth/resend-code` | none | Send a new SMS code |
| POST | `/auth/login` | none | Sign in with phone (customers/vendors) or email (administrators) + password |
| POST | `/auth/refresh` | none | Exchange a refresh token for new tokens |
| POST | `/auth/forgot-password` | none | Send a reset code by SMS |
| POST | `/auth/reset-password` | none | Set a new password with the SMS code |
| GET | `/auth/activation` | none | Check an administrator activation link (?token=) |
| POST | `/auth/activation` | none | Activate an administrator account and set its password |
| POST | `/auth/logout` | signed in | Sign out this device |
| POST | `/auth/logout-all` | signed in | Sign out every device |
| POST | `/auth/verify-email` | none | Confirm an e-mail address with the link token ({ token }) |
| POST | `/auth/verify-email/resend` | signed in | Send the e-mail confirmation link again |
| GET | `/auth/me` | signed in | Current user, roles, permissions and vendor memberships |
| GET | `/auth/sessions` | signed in | Signed-in devices |
| DELETE | `/auth/sessions/{id}` | signed in | Sign out one device |
| POST | `/auth/change-password` | signed in | Change password (signs out other devices) |
| PATCH | `/account/profile` | signed in | Update name, email, community display name |
| POST | `/account/avatar` | signed in | Upload a profile photo (multipart: image). Not for vendor owners: their store logo is their profile picture |
| DELETE | `/account/avatar` | signed in | Remove the profile photo |
| GET | `/account/staff-invites` | signed in | Invitations to join a store as staff (for my phone number) |
| POST | `/account/staff-invites/{id}/accept` | signed in | Accept a staff invitation |
| POST | `/account/staff-invites/{id}/decline` | signed in | Decline a staff invitation |
| POST | `/account/phone` | signed in | Start a phone number change ({ phone, currentPassword }; SMS code to the new number) |
| POST | `/account/phone/confirm` | signed in | Confirm the new phone number (old number is told by SMS; other devices signed out) |
| GET | `/account/message-preferences` | signed in | Whether you receive offers and news ({promotionalMessages}); account and order messages always arrive |
| PUT | `/account/message-preferences` | signed in | Turn offers and news on or off: {promotionalMessages: boolean} |
| GET | `/account/addresses` | signed in | Saved delivery addresses |
| POST | `/account/addresses` | signed in | Save an address |
| PATCH | `/account/addresses/{id}` | signed in | Edit an address |
| DELETE | `/account/addresses/{id}` | signed in | Delete an address |
| GET | `/seo/sitemap` | none | Everything indexable for sitemap.xml and landing pages: selling vendors, live meals, categories, places with food (cached 10 min) |
| GET | `/marketplace/home` | none | Home sections: trending, popular, featured, available now, categories |
| GET | `/marketplace/categories` | none | Food categories |
| GET | `/marketplace/meals` | none | Search and filter meals |
| GET | `/share/vendors/{slug}` | none | Share data for a store: shortUrl, text, title, imageUrl, whatsappUrl. The link is made once and never changes. Needs sharing.enabled |
| GET | `/share/meals/{id}` | none | Share data for a meal |
| GET | `/s/{code}` | none | Resolve a short link for the web page /s/{code}: { kind, target { vendorSlug, mealId }, preview { title, description, imageUrl } }. ?count=1 records one visit (from the person's browser, not from preview bots) |
| GET | `/marketplace/vendors/{slug}/reviews` | none | A store's visible reviews (newest first). meta.summary: { enabled, rating { average, count } (only from reviews.min_to_show), count, distribution } |
| GET | `/marketplace/meals/{id}` | optional | Meal detail with extras and vendor |
| GET | `/marketplace/vendors` | none | Search vendors |
| GET | `/marketplace/vendors/{slug}` | none | Vendor storefront with menu |
| POST | `/vendor/apply` | signed in | Apply to sell on ChooLink (acceptRefundPolicy: true and refundPolicyVersion required) |
| GET | `/vendor` | vendor member | My vendor profile, status, hours, zones, payout |
| PATCH | `/vendor` | vendor member (owner) | Update the vendor profile |
| POST | `/vendor/resubmit` | vendor member (owner) | Send the application back for review after changes (with acceptRefundPolicy + refundPolicyVersion when the current policy is not accepted yet) |
| GET | `/vendor/notification-settings` | vendor member (owner) | New-order SMS on/off and whether SMS will actually be sent (in-app and push are always on) |
| PATCH | `/vendor/notification-settings` | vendor member (owner) | Turn new-order SMS on or off ({ newOrderSms }) |
| GET | `/vendor/balance` | vendor member (owner) | What the store owes ChooLink after refunds, repay-by date, pause status, how to repay, history |
| POST | `/vendor/refund-policy/accept` | vendor member (owner) | Owner accepts the current vendor refund policy ({ acceptRefundPolicy: true, refundPolicyVersion }) |
| PATCH | `/vendor/availability` | vendor member | Open / close / pause new orders |
| PUT | `/vendor/hours` | vendor member (owner) | Replace opening hours |
| POST | `/vendor/zones` | vendor member (owner) | Add a delivery zone |
| PATCH | `/vendor/zones/{id}` | vendor member (owner) | Edit a delivery zone |
| DELETE | `/vendor/zones/{id}` | vendor member (owner) | Remove a delivery zone |
| POST | `/vendor/logo` | vendor member (owner) | Upload the logo (multipart: image). Also the owner's profile picture |
| DELETE | `/vendor/logo` | vendor member (owner) | Remove the logo |
| POST | `/vendor/cover` | vendor member (owner) | Upload the cover photo (multipart: image) |
| DELETE | `/vendor/cover` | vendor member (owner) | Remove the cover photo |
| GET | `/payout/banks` | signed in | Banks and Mobile Money providers for payouts (used by the vendor application too) |
| PUT | `/vendor/payout` | vendor member (owner) | Set the payout account (+ currentPassword). First account: live at once; changing a live one: waits for ChooLink's review |
| DELETE | `/vendor/payout/pending` | vendor member (owner) | Withdraw a payout change still waiting for review |
| GET | `/vendor/staff` | vendor member (owner) | Staff members and invitations waiting for an answer |
| POST | `/vendor/staff` | vendor member (owner) | Invite someone as staff by phone (they must accept; same answer whether or not the number has an account) |
| DELETE | `/vendor/staff/invites/{id}` | vendor member (owner) | Cancel an invitation |
| DELETE | `/vendor/staff/{id}` | vendor member (owner) | Remove a staff member |
| GET | `/vendor/analytics` | vendor member | Sales analytics (?period=today|week|month|last30, or custom with from/to) |
| GET | `/vendor/payouts` | vendor member (owner) | Real payout statuses from Paystack: waiting / pending (expected date) / paid out / refund deductions / blocked, with updatedAt (?period=…) |
| POST | `/vendor/deals` | vendor member | Start a deal (a named container of meals): {name? (2-60, default 'Deal on N meals'), mealIds[] | allMeals:true, dealPriceGhs (one meal) | percentOff, startsAt?, endsAt, days? (1=Mon..7=Sun), dailyFrom?/dailyTo? (HH:MM Ghana time), maxPortions? (per meal: the first N portions of EACH meal)}. Two deals can share a meal only if they can never be on at the same moment; clashing meals are skipped with reason OVERLAPS_DEAL. Response: {groupId, deal, created[], skipped[]} |
| GET | `/vendor/deals` | vendor member | The store's deals, one row per DEAL (?scope=current|past|all). {id, name, state, discount{percentOff, dealPriceGhs, allMeals}, startsAt, endsAt, days, dailyFrom, dailyTo, maxPortionsPerMeal, mealCount, activeMealCount, portionsSold, previewMeals[], canEdit, canRerun, rerunOf}. state: LIVE, WAITING (outside its days/hours), SCHEDULED, SOLD_OUT, ENDED, STOPPED. meta.enabled=false when deals.enabled is off |
| GET | `/vendor/deals/{id}` | vendor member | One deal with the meals inside it (meals[]: id (use it to stop one meal), mealName, dealPriceGhs, regularPriceGhs, percentOff, portionsSold, portionsLeft, state) |
| PATCH | `/vendor/deals/{id}` | vendor member | Edit a deal (all or nothing): {name?, percentOff? | dealPriceGhs?, startsAt? (only before it starts), endsAt?, days?, dailyFrom?, dailyTo?, maxPortions? (null = no limit; never below what is sold), addMealIds?}. A RUNNING deal can only get cheaper (to raise a price: stop it and Run again). Finished or stopped deals answer 409: use Run again |
| POST | `/vendor/deals/{id}/rerun` | vendor member | Run again: copies the deal (name, meals, discount, days, hours, limit) as a NEW deal at {startsAt?, endsAt, name?}. The old deal stays in the list as it was. Same response as starting a deal |
| POST | `/vendor/deals/stop` | vendor member | Stop deals now: {groupId} the whole deal, {dealIds[]} single meals inside a deal (the meals[].id from the detail), or {all:true}. Stopped deals stay in the list. Placed orders keep their price |
| GET | `/vendor/share` | vendor member | The store's share link, how often it and its meal links were opened in 30 days, and the most opened meal links (topMeals[]: mealId, name, shortUrl, text, whatsappUrl, clicks) |
| GET | `/vendor/reviews` | vendor member | The store's reviews (?unanswered=true). meta.summary has the true average and distribution |
| POST | `/vendor/reviews/{id}/reply` | vendor member (owner) | Owner: one public reply per review ({ reply }) |
| GET | `/vendor/insights` | vendor member | When customers order (by hour and weekday), repeat and new customers, meals that did not sell, low stock (?period=today|week|month|last30|custom) |
| GET | `/vendor/closures` | vendor member (owner) | Current and upcoming closures (holidays / breaks) |
| POST | `/group-orders` | signed in | Start a group order: {vendorId, title, fulfilment: PICKUP|DELIVERY, deliveryZoneId? (delivery), closesInMinutes? (10..group_orders.max_hours*60, default 60)}. Returns the group page with share {url,text,whatsappUrl} (the link is FRONTEND_URL/g/{code}) |
| GET | `/group-orders` | signed in | Groups I started or joined (?open=true|false). 'Current' = still open, or placed and the order is awaiting payment (awaitingPayment true, order {code,status,paymentStatus}); paid, expired or cancelled ones are past |
| GET | `/group-orders/preview/{code}` | none | Public invite preview for the page /g/{code}: title, host, store, pickup/delivery, closes at, people, canJoin + reason. No meals shown |
| POST | `/group-orders/join` | signed in | Join with the invite code: {code}. Joining twice is fine. Returns the group page |
| GET | `/group-orders/{id}` | signed in | The group page (members only): each person's meals and prices, delivery share, who owes what (totals add up to the order total), and for the host canPlace + placeBlockers. Priced live while open; after placing it shows what the order charged, with the order {id, code, status, paymentStatus} |
| PUT | `/group-orders/{id}/items` | signed in | Replace MY meals in the group: {items:[{mealId, quantity, extras:[{extraId, optionId?, quantity}]}]}. An empty list means 'nothing for me'. At most 10 lines and group_orders.max_qty_per_person plates |
| POST | `/group-orders/{id}/leave` | signed in | Leave the group (not the host); my meals are removed |
| DELETE | `/group-orders/{id}/members/{userId}` | signed in | Host removes a person (and their meals) while the group is open |
| POST | `/group-orders/{id}/place` | signed in | Host places the ONE order for everyone's meals: {paymentMode: SELF|PAY_FOR_ME, addressId?|delivery? (delivery), recipientName?, recipientPhone?, note?, payForMe?}. Same response as POST /orders plus group. Fails if a meal left the menu, the store is closed, or the minimum is not met (see placeBlockers) |
| POST | `/group-orders/{id}/cancel` | signed in | Host cancels an open group (before it is placed) |
| GET | `/vendor/support/cases` | vendor member | Problems customers reported on the store's orders (?open=true|false) |
| GET | `/vendor/support/cases/{id}` | vendor member | One report with its messages |
| POST | `/vendor/support/cases/{id}/messages` | vendor member | Answer a report: {body, stance?: ACCEPTS|DISPUTES}. ChooLink decides any refund |
| POST | `/vendor/closures` | vendor member (owner) | Close the store for whole days: {startsOn, endsOn, reason?} (YYYY-MM-DD, Ghana time, up to 90 days). Customers see it closed with the return day |
| DELETE | `/vendor/closures/{id}` | vendor member (owner) | Remove a closure (reopen) |
| GET | `/vendor/reliability` | vendor member | How many of the store's paid orders went through without a vendor failure (no answer in time, rejected, cancelled by the store), accept and prep speed (?days=) |
| GET | `/vendor/analytics/orders.csv` | vendor member (owner) | Orders export (CSV) |
| GET | `/vendor/meals` | vendor member | Menu |
| POST | `/vendor/meals/bulk` | vendor member | Change many meals at once: {mealIds[] | allMeals:true, action: SET_AVAILABLE|SET_SOLD_OUT|ARCHIVE|RESTORE|MOVE_CATEGORY (categoryId|null)|PRICE_PERCENT (percent -50..100)|SET_STOCK (stockQuantity)|STOP_STOCK}. Returns changed count and skipped meals with reasons |
| POST | `/vendor/meals` | vendor member | Add a meal with extras |
| GET | `/vendor/meals/{id}` | vendor member | Meal detail |
| PATCH | `/vendor/meals/{id}` | vendor member | Edit a meal (extras are synced) |
| DELETE | `/vendor/meals/{id}` | vendor member | Archive a meal |
| POST | `/vendor/meals/{id}/restore` | vendor member | Restore an archived meal |
| PATCH | `/vendor/meals/{id}/availability` | vendor member | Mark available / sold out |
| PATCH | `/vendor/meals/{id}/extras/{extraId}/availability` | vendor member | Mark an extra available / sold out |
| PATCH | `/vendor/meals/{id}/extras/{extraId}/options/{optionId}/availability` | vendor member | Mark one price option of an extra available / sold out |
| POST | `/vendor/meals/{id}/images` | vendor member | Add a photo (multipart: image), max 3 |
| DELETE | `/vendor/meals/{id}/images/{imageId}` | vendor member | Remove a photo |
| PUT | `/vendor/meals/{id}/images/order` | vendor member | Reorder photos (first = cover) |
| GET | `/vendor/orders` | vendor member | Incoming and past orders. Filters: status, bucket, from/to, date (YYYY-MM-DD business day), q (search: daily number, reference, name on the order, meal) |
| GET | `/vendor/orders/{id}` | vendor member | Order detail |
| POST | `/vendor/orders/{id}/notifications/read` | vendor member | Mark this order's unread in-app notifications as read (they stay in history). Body {snapshotAt?}: only those created up to that time (when the screen was loaded); later alerts stay unread. Returns {ids, count, unread} |
| POST | `/vendor/orders/{id}/accept` | vendor member | Accept a paid order |
| POST | `/vendor/orders/{id}/reject` | vendor member | Reject a paid order (refunds the customer) |
| POST | `/vendor/orders/{id}/cancel` | vendor member | Cancel an accepted order (refunds the customer) |
| POST | `/vendor/orders/{id}/cancellation` | vendor member | Approve or decline a customer's cancellation request |
| POST | `/vendor/orders/{id}/preparing` | vendor member | Mark preparing |
| POST | `/vendor/orders/{id}/ready` | vendor member | Mark ready for pickup / dispatch |
| POST | `/vendor/orders/{id}/dispatch` | vendor member | Send out for delivery with the delivery guy's name and phone (both get each other's details by SMS) |
| POST | `/vendor/orders/{id}/attempt-failed` | vendor member | Record a failed delivery attempt |
| POST | `/vendor/orders/{id}/redispatch` | vendor member | Send out again after a failed attempt |
| POST | `/vendor/orders/{id}/complete` | vendor member | Pickup: complete with the 2-digit collection code (body: code, optional orderNumber, which must match this order) |
| POST | `/vendor/orders/{id}/delivered` | vendor member | Delivery: mark the order delivered |
| GET | `/delivery/{token}` | none | Delivery guy's page: buyer's name, phone and directions |
| POST | `/delivery/{token}/delivered` | none | Delivery guy marks the order delivered |
| POST | `/orders/quote` | signed in | Price a cart (no order is created) |
| POST | `/orders` | signed in | Place an order (SELF, PAY_FOR_ME or COMMUNITY) |
| GET | `/orders` | signed in | My orders |
| GET | `/orders/{id}` | signed in | Order detail (pickup: 2-digit collection code once paid; delivery: the delivery guy's name and phone once sent out) |
| POST | `/orders/{id}/received` | signed in | Delivery: the buyer confirms the food arrived |
| POST | `/orders/{id}/reorder` | signed in | Order again: a fresh cart built from a past order of yours using the CURRENT menu and prices (nothing is created). Returns cart (send it to POST /orders/quote), lines with priceChange/status, removed, changes, problems, canCheckout. Needs reorder.enabled |
| GET | `/favourites/ids` | signed in | Ids of every saved meal and vendor (to paint the hearts) |
| GET | `/favourites/meals` | signed in | Saved meals as meal cards (live ones only), newest saved first |
| GET | `/favourites/vendors` | signed in | Saved vendors (selling ones only), newest saved first |
| PUT | `/favourites/meals/{id}` | signed in | Save a meal (saving twice is fine). Limit favourites.max_per_user |
| DELETE | `/favourites/meals/{id}` | signed in | Remove a saved meal |
| PUT | `/favourites/vendors/{id}` | signed in | Save a vendor |
| DELETE | `/favourites/vendors/{id}` | signed in | Remove a saved vendor |
| PUT | `/orders/{id}/review` | signed in | Rate a COMPLETED order 1-5 stars with an optional comment ({ rating, comment }); creates the review, or changes it for reviews.edit_hours until the store replies. The order detail returns review { enabled, canReview, canEdit, review } |
| POST | `/orders/{id}/pay` | signed in | Start Paystack payment (returns authorizationUrl) |
| PATCH | `/orders/{id}/items` | signed in | Change quantities/extras of the meals already in an unpaid order, or remove one (never add new meals); refused while someone is paying |
| PATCH | `/orders/{id}/delivery` | signed in | Change delivery details before acceptance |
| POST | `/orders/{id}/cancel` | signed in | Cancel (or request cancellation after acceptance). An unpaid community request or Pay for Me link is taken down with it |
| POST | `/orders/{id}/problems` | signed in | Report a problem with your paid order: {kind: WRONG_ITEM|MISSING_ITEM|QUALITY|LATE|NOT_DELIVERED|OVERCHARGED|OTHER, description}. Order detail says if you can (support.canReport) |
| GET | `/support/cases` | signed in | Your reports (?open=true|false) |
| GET | `/support/cases/{id}` | signed in | One of your reports with its messages |
| POST | `/support/cases/{id}/messages` | signed in | Add a message to your open report: {body} |
| POST | `/support/cases/{id}/withdraw` | signed in | Withdraw your open report |
| GET | `/support/whatsapp` | signed in | ChooLink's WhatsApp support link (?orderCode= fills the message); whatsapp is null when no number is set |
| GET | `/payments/{reference}` | none | Payment result for the Paystack return page (verifies); includes payer-safe refunds[] for this payment |
| GET | `/pay/{token}` | none | Open a Pay for Me link |
| POST | `/pay/{token}` | optional | Pay through a Pay for Me link (guest or signed in) |
| GET | `/community` | none | Open community meal requests |
| GET | `/community/{id}` | none | Community request detail |
| POST | `/community/{id}/contribute` | optional | Pay for a community request (guest or signed in) |
| POST | `/community/{id}/report` | signed in | Report a community request |
| POST | `/orders/{id}/thank-you` | signed in | Thank whoever paid for this order (Pay for Me / community) |
| GET | `/community/thank-you` | signed in | Thank-you messages I received |
| GET | `/notifications` | signed in | In-app notifications |
| GET | `/notifications/unread-count` | signed in | Unread count |
| POST | `/notifications/{id}/read` | signed in | Mark one read |
| POST | `/notifications/read-all` | signed in | Mark all read |
| GET | `/push/config` | signed in | Web push public key and status |
| POST | `/push/subscriptions` | signed in | Register this browser for push |
| GET | `/push/subscriptions` | signed in | My push devices |
| DELETE | `/push/subscriptions/{id}` | signed in | Remove a push device |
| POST | `/push/unsubscribe` | signed in | Unregister this browser (by endpoint) |
| POST | `/push/test` | signed in | Send a test push to my devices |
| GET | `/admin/push/health` | administrator: SETTINGS_MANAGE | Push delivery health |
| GET | `/admin/analytics` | administrator: ANALYTICS_VIEW | Platform analytics |
| GET | `/admin/payouts` | administrator: PAYMENTS_MANAGE | Payouts needing attention (blocked / failed / pending) and refunds awaiting Paystack's deduction figures |
| POST | `/admin/payouts/sync` | administrator: PAYMENTS_MANAGE | Refresh the copy of Paystack's payouts now |
| GET | `/admin/reviews` | administrator: VENDORS_VIEW | All reviews (?status=VISIBLE|HIDDEN, ?vendorId, ?maxRating=2 for low ratings, ?search) |
| POST | `/admin/reviews/{id}/hide` | administrator: VENDORS_MANAGE | Hide a review that breaks the rules ({ reason }); it leaves the ratings and stays on record |
| POST | `/admin/reviews/{id}/unhide` | administrator: VENDORS_MANAGE | Make a hidden review visible again |
| GET | `/admin/reliability` | administrator: VENDORS_VIEW | Vendors ordered by reliability, lowest first (?below=true only those under the alert level) |
| GET | `/admin/vendors/{id}/reliability` | administrator: VENDORS_VIEW | One vendor's reliability (?days=) |
| GET | `/admin/vendors/{id}/payouts` | administrator: PAYMENTS_MANAGE | One vendor's payout statuses (?period=…) |
| GET | `/admin/analytics/vendors/{id}` | administrator: ANALYTICS_VIEW | One vendor's analytics |
| GET | `/admin/reports/orders.csv` | administrator: REPORTS_EXPORT | All orders (CSV) |
| GET | `/admin/reports/commission.csv` | administrator: REPORTS_EXPORT | Commission by vendor (CSV) |
| GET | `/admin/vendor-balances` | administrator: PAYMENTS_VIEW | Vendors who owe after refunds: amount, since, repay-by, paused or not (?onHold=true, ?overdue=true, ?vendorId=) |
| GET | `/admin/users` | administrator: USERS_VIEW | Accounts (?kind=customer|vendor|admin) |
| GET | `/admin/users/{id}` | administrator: USERS_VIEW | Account detail |
| POST | `/admin/users/{id}/deactivate` | administrator: USERS_MANAGE | Deactivate an account |
| POST | `/admin/users/{id}/reactivate` | administrator: USERS_MANAGE | Reactivate an account |
| GET | `/admin/roles` | administrator: STAFF_MANAGE | Administrator roles |
| GET | `/admin/permissions` | administrator: STAFF_MANAGE | Permission catalogue |
| POST | `/admin/admins` | administrator: STAFF_MANAGE | Invite an administrator (activation email) |
| POST | `/admin/admins/{id}/resend-activation` | administrator: STAFF_MANAGE | Email a new activation link |
| PUT | `/admin/admins/{id}/roles` | administrator: STAFF_MANAGE | Replace an administrator's roles |
| GET | `/admin/vendors` | administrator: VENDORS_VIEW | Vendors and applications |
| GET | `/admin/vendors/{id}` | administrator: VENDORS_VIEW | Vendor detail |
| POST | `/admin/vendors/{id}/approve` | administrator: VENDORS_MANAGE | Approve (also sets up the payout subaccount) |
| POST | `/admin/vendors/{id}/reject` | administrator: VENDORS_MANAGE | Reject an application |
| POST | `/admin/vendors/{id}/request-changes` | administrator: VENDORS_MANAGE | Ask the applicant for changes |
| POST | `/admin/vendors/{id}/payout-change` | administrator: VENDORS_MANAGE | Approve or reject a pending payout account change ({ approve, note }) |
| PATCH | `/admin/vendors/{id}/order-sms` | administrator: VENDORS_MANAGE | Stop or allow new-order SMS for one store ({ blocked, reason }) |
| POST | `/admin/vendors/{id}/suspend` | administrator: VENDORS_MANAGE | Suspend a vendor |
| POST | `/admin/vendors/{id}/reactivate` | administrator: VENDORS_MANAGE | Lift a suspension |
| POST | `/admin/vendors/{id}/payout/retry` | administrator: VENDORS_MANAGE | Retry the Paystack subaccount setup |
| PUT | `/admin/vendors/{id}/commission` | administrator: VENDORS_MANAGE, SETTINGS_MANAGE | Vendor-specific commission (null = platform rate) |
| POST | `/admin/vendors/{id}/waive-debt` | administrator: PAYMENTS_MANAGE | Forgive money a vendor owes after a refund ({ amountGhs?, reason }); omit amountGhs to forgive all of it. Not a repayment: no thank-you is sent |
| PATCH | `/admin/vendors/{id}/test-vendor` | administrator: VENDORS_MANAGE | Mark a store as a test store ({ isTestVendor }): its payout problems are not alerted |
| POST | `/admin/vendors/{id}/recovery-payments` | administrator: PAYMENTS_MANAGE | Record money a vendor paid back ({ amountGhs, note }); reopens a paused store once cleared |
| GET | `/admin/categories` | administrator: CATALOG_MANAGE | Categories |
| POST | `/admin/categories` | administrator: CATALOG_MANAGE | Add a category |
| PATCH | `/admin/categories/{id}` | administrator: CATALOG_MANAGE | Edit a category |
| POST | `/admin/categories/{id}/image` | administrator: CATALOG_MANAGE | Category image (multipart: image) |
| GET | `/admin/promotions` | administrator: CATALOG_MANAGE | Featured meals and vendors |
| POST | `/admin/promotions` | administrator: CATALOG_MANAGE | Feature a meal or vendor |
| PUT | `/admin/promotions/{id}` | administrator: CATALOG_MANAGE | Edit a promotion |
| DELETE | `/admin/promotions/{id}` | administrator: CATALOG_MANAGE | Remove a promotion |
| GET | `/admin/orders` | administrator: ORDERS_VIEW | All orders |
| GET | `/admin/orders/{id}` | administrator: ORDERS_VIEW | Order detail with events, payments, refunds |
| POST | `/admin/orders/{id}/cancel` | administrator: ORDERS_MANAGE | Cancel and refund |
| POST | `/admin/orders/{id}/complete` | administrator: ORDERS_MANAGE | Complete without a handover code (dispute resolution) |
| POST | `/admin/orders/{id}/reset-handover` | administrator: ORDERS_MANAGE | Unlock pickup collection after too many wrong codes |
| GET | `/admin/payments` | administrator: PAYMENTS_VIEW | Payments |
| POST | `/admin/payments/{reference}/verify` | administrator: PAYMENTS_MANAGE | Re-check a payment with Paystack |
| POST | `/admin/payments/{reference}/clear-review` | administrator: PAYMENTS_MANAGE | Mark a flagged payment as reviewed |
| GET | `/admin/messages/audience` | administrator: MESSAGES_SEND | Search people or stores to pick by hand: ?type=ADMIN|VENDOR|CUSTOMER&q=&page=&limit=. Contacts are masked; reach says whether email/SMS can reach them |
| POST | `/admin/messages/preview` | administrator: MESSAGES_SEND | Counts only, nothing is sent: {kind: SERVICE|PROMOTIONAL, channels, audience:[{type, mode: ALL|SELECTED, ids?, includeStaff?, statuses?}]} -> people per group and channel, who is skipped and why, blockers, warnings |
| POST | `/admin/messages/test` | administrator: MESSAGES_SEND | Send the message to yourself only, by the chosen channels: {kind, channels, email?, sms?, push?} |
| GET | `/admin/messages` | administrator: MESSAGES_SEND | Sent messages with per-channel progress (?status=SENDING|COMPLETED|CANCELLED, ?kind=) |
| POST | `/admin/messages` | administrator: MESSAGES_SEND | Send a message: preview body + email/sms/push content + idempotencyKey + expectedRecipients {EMAIL?,SMS?,PUSH?} (the numbers the admin confirmed). Delivery runs in the background |
| GET | `/admin/messages/{id}` | administrator: MESSAGES_SEND | One message: content, audience, progress per channel, failures, what is waiting, phone-notification stats, canCancel/canRetry |
| GET | `/admin/messages/{id}/deliveries` | administrator: MESSAGES_SEND | Who got it: one row per person per channel, masked contact, status, reason (?channel=, ?status=) |
| POST | `/admin/messages/{id}/cancel` | administrator: MESSAGES_SEND | Stop sending: nothing further goes out ({reason?}); messages already sent cannot be recalled |
| POST | `/admin/messages/{id}/retry-failed` | administrator: MESSAGES_SEND | Try failed deliveries again ({includeUnknown?: true} also retries ones that may already have been delivered) |
| GET | `/admin/support/cases` | administrator: ORDERS_VIEW | Support cases (?status=open|OPEN|IN_REVIEW|RESOLVED, ?kind=, ?q= case or order code) |
| GET | `/admin/support/cases/{id}` | administrator: ORDERS_VIEW | One case: messages, vendor's stance, order money and refunds so far |
| POST | `/admin/support/cases/{id}/messages` | administrator: ORDERS_MANAGE | Reply to the customer and the store ({body}); moves the case to IN_REVIEW |
| POST | `/admin/support/cases/{id}/resolve` | administrator: PAYMENTS_MANAGE | Decide: {outcome: REFUND_FULL|REFUND_PARTIAL (amountGhs)|NO_REFUND, fault: VENDOR|PLATFORM (for refunds), note}. A refund is created through the normal refund flow |
| GET | `/admin/refunds` | administrator: PAYMENTS_VIEW | Refunds (?status=PENDING_APPROVAL|REQUESTED|PROCESSING|COMPLETED|FAILED|NEEDS_ATTENTION, ?open=true, ?overdue=true, ?dueSoon=true, ?orderId=) |
| GET | `/admin/refunds/summary` | administrator: PAYMENTS_VIEW | Needs-attention counts: to approve, failed, late, due soon |
| GET | `/admin/refunds/{id}` | administrator: PAYMENTS_VIEW | One refund with order, vendor, payer and allowed actions |
| POST | `/admin/refunds/{id}/approve` | administrator: PAYMENTS_MANAGE | Approve a refund and send it to Paystack |
| POST | `/admin/refunds/{id}/retry` | administrator: PAYMENTS_MANAGE | Retry a failed refund |
| POST | `/admin/refunds/{id}/completed-manually` | administrator: PAYMENTS_MANAGE | Record a refund paid outside Paystack (also for one waiting for approval) |
| GET | `/admin/community` | administrator: COMMUNITY_MODERATE | Community requests |
| GET | `/admin/community/reports` | administrator: COMMUNITY_MODERATE | Open reports |
| GET | `/admin/community/{id}` | administrator: COMMUNITY_MODERATE | Request detail with reports |
| POST | `/admin/community/{id}/moderate` | administrator: COMMUNITY_MODERATE | Hide, restore or remove |
| GET | `/admin/overview` | administrator: DASHBOARD_VIEW | The admin home (?period=today|week|month|last30): headline figures (total sales, vendor share, ChooLink revenue, expenses, net, remaining with GREEN/AMBER/RED), what needs attention (links), and where the money stands. Parts you may not see are left out |
| GET | `/admin/finance/summary` | administrator: FINANCE_VIEW | Revenue split (everyone / vendors / ChooLink), approved expenses by category and net, for this month, this year and all time; remaining = ChooLink revenue since tracking started minus approved expenses |
| GET | `/admin/finance/monthly` | administrator: FINANCE_VIEW | Month by month revenue, expenses and net for the last N months (?months=12, oldest first) |
| GET | `/admin/expenses/categories` | administrator: FINANCE_VIEW | Expense categories |
| GET | `/admin/expenses` | administrator: FINANCE_VIEW | Expenses and reversals, waiting ones first (?status=PENDING|APPROVED|REJECTED|EXPIRED|CANCELLED, ?category=, ?kind=EXPENSE|REVERSAL, ?from=&to= (dates), ?mine=true, ?awaitingMe=true). Waiting ones show approvals {received, needed} |
| POST | `/admin/expenses` | administrator: EXPENSES_RECORD | Record an expense (multipart form: amountGhs, category, incurredOn YYYY-MM-DD, description, supplier?, idempotencyKey, receipt? image). It counts only after the other super administrators approve it |
| GET | `/admin/expenses/{id}` | administrator: FINANCE_VIEW | One expense: votes, approvals needed, canVote, canCancel, canReverse, receiptUrl |
| GET | `/admin/expenses/{id}/receipt` | administrator: FINANCE_VIEW | The receipt photo (private; sign-in required) |
| POST | `/admin/expenses/{id}/vote` | administrator: FINANCE_VIEW | A super administrator (not the one who recorded it) approves or rejects: {decision: APPROVE|REJECT, note? (required to reject)} |
| POST | `/admin/expenses/{id}/cancel` | administrator: FINANCE_VIEW | Cancel an expense that is still waiting (the person who recorded it, or a super administrator) |
| POST | `/admin/expenses/{id}/reverse` | administrator: EXPENSES_RECORD | Correct an approved expense: records a reversal that also needs approval ({reason, idempotencyKey}). Approved expenses are never edited or deleted |
| GET | `/admin/settings/changes` | administrator: SETTINGS_MANAGE | Requests to change protected settings (who approves money): waiting ones first |
| POST | `/admin/settings/changes/{id}/approve` | administrator: SETTINGS_MANAGE | A second super administrator approves a protected setting change (it applies at once) |
| POST | `/admin/settings/changes/{id}/reject` | administrator: SETTINGS_MANAGE | Reject it: {note} |
| POST | `/admin/settings/changes/{id}/cancel` | administrator: SETTINGS_MANAGE | The person who asked withdraws it |
| GET | `/admin/settings` | administrator: SETTINGS_MANAGE | Platform settings |
| GET | `/admin/policies/vendor-refund` | administrator: VENDORS_VIEW | Vendor refund policy versions, acceptances, vendors yet to accept |
| POST | `/admin/policies/vendor-refund` | administrator: SETTINGS_MANAGE | Publish a new version ({ title, summary, body }); vendors are asked to accept it |
| PUT | `/admin/settings/{key}` | administrator: SETTINGS_MANAGE | Change a setting ({ value }). Protected settings (expenses.approval_mode, expenses.min_approvals, finance.tracking_from) wait for a second super administrator and answer {pending: true, requestId}; with only one super administrator they apply at once |
| GET | `/admin/audit-logs` | administrator: AUDIT_VIEW | Audit log |
| GET | `/admin/audit-logs/{id}` | administrator: AUDIT_VIEW | Audit entry with old/new values |
