# ChooLink roadmap (kept with the code so nothing is forgotten)

Agreed: we build all of this over time, one solid piece at a time, each with tests and, where it makes sense, an admin setting that can be switched on and off.
Mark an item **Done** here when it ships. Money-touching items always get a test against real figures first.

## Done
- Group orders placed but still awaiting payment stay under "My groups" (with order status and a Pay now cue) until paid, instead of moving to Past groups showing "Placed"
- Messages from administrators to administrators, vendors and customers by email, SMS and push: audience picker, preview, safe batch delivery (no duplicates, retries, cancel, retry-failed), unsubscribe + account preference
- Paystack fee payer setting, extras with up to 3 price options, duplicate image fix, daily order numbers, stronger notifications/push/SMS
- "Time up" order status; payouts, debts and refunds from real Paystack data; refund-fee policy ("whoever caused it pays")
- Payment/refund safety: manual refund guard, amount check, audit log append-only, super-admin e-mails on money changes
- Fair mix food list (settings: `marketplace.ranking`, `marketplace.rotation_hours`, `marketplace.new_vendor_days`)
- Ratings and reviews (settings: `reviews.enabled`, `reviews.window_days`, `reviews.edit_hours`, `reviews.min_to_show`, `reviews.vendor_replies`, `marketplace.rating_lift`)
- Favourites, reorder, share links; vendor slow-day deals: named, editable, stoppable, run again, non-overlapping (settings: `favourites.enabled`, `deals.*`; the discount limits are public)
- Group / office orders (settings: `group_orders.enabled`, `.max_people`, `.max_hours`, `.max_qty_per_person`; cron job `group-orders`)
- Vendor tools: stock counts with sold-out and low-stock alerts (`menu.stock_tracking`, `menu.low_stock_threshold`), holiday closures, bulk menu edit, insights (best sellers, busiest hours, repeat customers)
- Support: "report a problem" cases with vendor reply and admin decision (refund full/partial/none through the normal refund flow), WhatsApp support link (settings: `support.enabled`, `support.report_window_hours`, `support.whatsapp_number`)
- Cron tidy-up after the Neon compute investigation (2026-12-27): vendor "still waiting" reminder now follows the tick interval (`CRON_INTERVAL_MINUTES`), `purge` runs about daily and audits only when it removed something, no needless SMS/push passes in `group-orders`, `vendor-debt` and `paystack-sync`
- Vendor reliability score + admin alerts (settings: `vendors.reliability_alerts`, `_window_days`, `_min_orders`, `_min_percent`, `_notify_vendor`)

## Later (not now)
- WhatsApp order updates (needs a WhatsApp Business provider such as Meta or Twilio; only a click-to-chat support link exists).
- ~~3. Scheduled orders~~ removed for now (decided 2026-12-16); revisit only if asked.
- 6. Delivery enhancements (existing vendor-run delivery is managing): better addresses and failed-delivery prevention, live status, a ChooLink rider network.
- 7. Wallet / ChooLink credit (money feature, ledger first).
- Decided against: split payments for group orders (2026-12-18). ChooLink only deals with the host, who pays the one order; how friends settle with the host is not ChooLink's business.
- Decided against: promo codes and referrals (only vendor-run deals, which are done).

## Safety / operations (do when the time comes)
- Auto-approve small refunds for clear cases (vendor timeout, duplicate payment) as an admin setting: `refunds.auto_approve_enabled`, `refunds.auto_approve_max_ghs`, `refunds.auto_approve_cases`. Approval stays ON until the payout/refund system has run for a few weeks.
- Daily ledger-vs-Paystack comparison with an alert on any difference.
- Second approver for large waive-debt / repayments (only once there are two or more admins).
- Fraud limits: repeated cancel-and-refund patterns, one payer across many vendors.
- Status page / uptime alerts for ChooLink itself; alert if the external cron stops (no run for X minutes).

## Open items from earlier work
- GH₵2 real test refund to see how Paystack splits a partial refund.
- Clear SPYTA's old GH₵24.25 debt with the waive action after deploying.
- Publish the new vendor refund policy version (vendor-fault Paystack fee), with legal review.
- Frontend prompts to run in order: `FRONTEND_PROMPT_time_up_status.md`, then `FRONTEND_PROMPT_payouts_debts_refunds.md`, then `FRONTEND_PROMPT_reviews.md`, then `FRONTEND_PROMPT_favourites_reorder_share.md`, `FRONTEND_PROMPT_vendor_deals.md`, `FRONTEND_PROMPT_vendor_tools.md`, `FRONTEND_PROMPT_support.md`, `FRONTEND_PROMPT_group_orders.md`.

## Finance (done: api-updated-22)
- Revenue split, expenses with super-administrator approval, reversals, receipts, protected settings, cleaned-up admin overview. Frontend: `FRONTEND_PROMPT_finance.md`.
- Later, if wanted: recurring expenses, per-category monthly budgets, CSV export of the monthly P&L.
