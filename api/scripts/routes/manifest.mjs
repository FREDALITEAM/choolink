/**
 * Single source of truth for every HTTP endpoint under /api/v1.
 * `npm run routes:generate` writes src/app/api/v1/**\/route.ts from this list (and docs/API.md).
 *
 * Entry: [METHOD, path, kind, options, "Controller.method", "description"]
 *  kind: public | optional | authed | vendor | admin
 *  options (vendor): owner = OWNER only, verified = vendor must be VERIFIED, suspended = allowed while SUSPENDED
 *  options (admin):  perms = [...Permission keys] (all required), any = [...] (one required)
 */
const C = (controller, file) => ({ controller, file });
export const CONTROLLERS = {
  AuthController: C("AuthController", "@/modules/auth/auth.controller"),
  AccountController: C("AccountController", "@/modules/account/account.controller"),
  ConfigController: C("ConfigController", "@/modules/config/config.controller"),
  MarketplaceController: C("MarketplaceController", "@/modules/marketplace/marketplace.controller"),
  VendorController: C("VendorController", "@/modules/vendor/vendor.controller"),
  MenuController: C("MenuController", "@/modules/menu/menu.controller"),
  OrderController: C("OrderController", "@/modules/order/order.controller"),
  PaymentController: C("PaymentController", "@/modules/payment/payment.controller"),
  CommunityController: C("CommunityController", "@/modules/community/community.controller"),
  NotificationController: C("NotificationController", "@/modules/notification/notification.controller"),
  AnalyticsController: C("AnalyticsController", "@/modules/analytics/analytics.controller"),
  AdminController: C("AdminController", "@/modules/admin/admin.controller"),
  CronController: C("CronController", "@/modules/cron/cron.controller"),
  PolicyController: C("PolicyController", "@/modules/policy/policy.controller"),
  SeoController: C("SeoController", "@/modules/seo/seo.controller"),
};

const V = {};                                  // any active vendor member (incl. pending review: they can build their menu)
const VO = { owner: true };
const VS = { verified: true, suspended: true }; // order work: finishing paid orders is allowed while suspended
const A = (...perms) => ({ perms });

export const ROUTES = [
  // ── system ──
  ["GET", "/health", "public", {}, "@health", "Liveness and database check"],
  ["GET", "/config", "public", {}, "ConfigController.get", "App configuration for the web app (public settings, regions, feature availability)"],
  ["GET", "/policies/vendor-refund", "public", {}, "PolicyController.vendorRefundPolicy", "Current vendor refund policy (title, summary, markdown body, version)"],
  ["GET", "/policies/vendor-refund/[version]", "public", {}, "PolicyController.vendorRefundPolicyVersion", "An earlier version of the vendor refund policy"],
  ["POST", "/cron/tick", "public", {}, "CronController.tick", "Run all background jobs (Bearer CRON_SECRET)"],
  ["POST", "/cron/[job]", "public", {}, "CronController.job", "Run one background job (Bearer CRON_SECRET)"],
  ["POST", "/webhooks/paystack", "public", { skipDefaultLimits: true }, "PaymentController.paystackWebhook", "Paystack webhook (signature verified)"],

  // ── auth ──
  ["POST", "/auth/register", "public", {}, "AuthController.register", "Create a customer account (phone + password); sends an SMS code"],
  ["POST", "/auth/verify-phone", "public", {}, "AuthController.verifyPhone", "Confirm the phone with the SMS code; signs in"],
  ["POST", "/auth/resend-code", "public", {}, "AuthController.resendCode", "Send a new SMS code"],
  ["POST", "/auth/login", "public", {}, "AuthController.login", "Sign in with phone (customers/vendors) or email (administrators) + password"],
  ["POST", "/auth/refresh", "public", {}, "AuthController.refresh", "Exchange a refresh token for new tokens"],
  ["POST", "/auth/forgot-password", "public", {}, "AuthController.forgotPassword", "Send a reset code by SMS"],
  ["POST", "/auth/reset-password", "public", {}, "AuthController.resetPassword", "Set a new password with the SMS code"],
  ["GET", "/auth/activation", "public", {}, "AuthController.verifyActivation", "Check an administrator activation link (?token=)"],
  ["POST", "/auth/activation", "public", {}, "AuthController.activate", "Activate an administrator account and set its password"],
  ["POST", "/auth/logout", "authed", {}, "AuthController.logout", "Sign out this device"],
  ["POST", "/auth/logout-all", "authed", {}, "AuthController.logoutAll", "Sign out every device"],
  ["POST", "/auth/verify-email", "public", {}, "AuthController.verifyEmail", "Confirm an e-mail address with the link token ({ token })"],
  ["POST", "/auth/verify-email/resend", "authed", {}, "AuthController.resendEmailVerification", "Send the e-mail confirmation link again"],
  ["GET", "/auth/me", "authed", {}, "AuthController.me", "Current user, roles, permissions and vendor memberships"],
  ["GET", "/auth/sessions", "authed", {}, "AuthController.sessions", "Signed-in devices"],
  ["DELETE", "/auth/sessions/[id]", "authed", {}, "AuthController.revokeSession", "Sign out one device"],
  ["POST", "/auth/change-password", "authed", {}, "AuthController.changePassword", "Change password (signs out other devices)"],

  // ── account ──
  ["PATCH", "/account/profile", "authed", {}, "AccountController.updateProfile", "Update name, email, community display name"],
  ["POST", "/account/avatar", "authed", {}, "AccountController.uploadAvatar", "Upload a profile photo (multipart: image). Not for vendor owners: their store logo is their profile picture"],
  ["DELETE", "/account/avatar", "authed", {}, "AccountController.removeAvatar", "Remove the profile photo"],
  ["GET", "/account/staff-invites", "authed", {}, "VendorController.myStaffInvites", "Invitations to join a store as staff (for my phone number)"],
  ["POST", "/account/staff-invites/[id]/accept", "authed", {}, "VendorController.acceptStaffInvite", "Accept a staff invitation"],
  ["POST", "/account/staff-invites/[id]/decline", "authed", {}, "VendorController.declineStaffInvite", "Decline a staff invitation"],
  ["POST", "/account/phone", "authed", {}, "AccountController.requestPhoneChange", "Start a phone number change ({ phone, currentPassword }; SMS code to the new number)"],
  ["POST", "/account/phone/confirm", "authed", {}, "AccountController.confirmPhoneChange", "Confirm the new phone number (old number is told by SMS; other devices signed out)"],
  ["GET", "/account/addresses", "authed", {}, "AccountController.listAddresses", "Saved delivery addresses"],
  ["POST", "/account/addresses", "authed", {}, "AccountController.createAddress", "Save an address"],
  ["PATCH", "/account/addresses/[id]", "authed", {}, "AccountController.updateAddress", "Edit an address"],
  ["DELETE", "/account/addresses/[id]", "authed", {}, "AccountController.deleteAddress", "Delete an address"],

  // ── marketplace (public browsing) ──
  ["GET", "/seo/sitemap", "public", {}, "SeoController.sitemap", "Everything indexable for sitemap.xml and landing pages: selling vendors, live meals, categories, places with food (cached 10 min)"],
  ["GET", "/marketplace/home", "public", {}, "MarketplaceController.home", "Home sections: trending, popular, featured, available now, categories"],
  ["GET", "/marketplace/categories", "public", {}, "MarketplaceController.categories", "Food categories"],
  ["GET", "/marketplace/meals", "public", {}, "MarketplaceController.meals", "Search and filter meals"],
  ["GET", "/marketplace/meals/[id]", "optional", {}, "MarketplaceController.meal", "Meal detail with extras and vendor"],
  ["GET", "/marketplace/vendors", "public", {}, "MarketplaceController.vendors", "Search vendors"],
  ["GET", "/marketplace/vendors/[slug]", "public", {}, "MarketplaceController.storefront", "Vendor storefront with menu"],

  // ── vendor workspace ──
  ["POST", "/vendor/apply", "authed", {}, "VendorController.apply", "Apply to sell on ChooLink (acceptRefundPolicy: true and refundPolicyVersion required)"],
  ["GET", "/vendor", "vendor", V, "VendorController.getMine", "My vendor profile, status, hours, zones, payout"],
  ["PATCH", "/vendor", "vendor", VO, "VendorController.updateProfile", "Update the vendor profile"],
  ["POST", "/vendor/resubmit", "vendor", VO, "VendorController.resubmit", "Send the application back for review after changes (with acceptRefundPolicy + refundPolicyVersion when the current policy is not accepted yet)"],
  ["GET", "/vendor/notification-settings", "vendor", { owner: true, suspended: true }, "VendorController.notificationSettings", "New-order SMS on/off and whether SMS will actually be sent (in-app and push are always on)"],
  ["PATCH", "/vendor/notification-settings", "vendor", { owner: true, suspended: true }, "VendorController.updateNotificationSettings", "Turn new-order SMS on or off ({ newOrderSms })"],
  ["GET", "/vendor/balance", "vendor", { owner: true, suspended: true }, "VendorController.balance", "What the store owes ChooLink after refunds, repay-by date, pause status, how to repay, history"],
  ["POST", "/vendor/refund-policy/accept", "vendor", { owner: true, suspended: true }, "PolicyController.vendorAccept", "Owner accepts the current vendor refund policy ({ acceptRefundPolicy: true, refundPolicyVersion })"],
  ["PATCH", "/vendor/availability", "vendor", V, "VendorController.setAvailability", "Open / close / pause new orders"],
  ["PUT", "/vendor/hours", "vendor", VO, "VendorController.setHours", "Replace opening hours"],
  ["POST", "/vendor/zones", "vendor", VO, "VendorController.createZone", "Add a delivery zone"],
  ["PATCH", "/vendor/zones/[id]", "vendor", VO, "VendorController.updateZone", "Edit a delivery zone"],
  ["DELETE", "/vendor/zones/[id]", "vendor", VO, "VendorController.removeZone", "Remove a delivery zone"],
  ["POST", "/vendor/logo", "vendor", VO, "VendorController.uploadLogo", "Upload the logo (multipart: image). Also the owner's profile picture"],
  ["DELETE", "/vendor/logo", "vendor", VO, "VendorController.removeLogo", "Remove the logo"],
  ["POST", "/vendor/cover", "vendor", VO, "VendorController.uploadCover", "Upload the cover photo (multipart: image)"],
  ["DELETE", "/vendor/cover", "vendor", VO, "VendorController.removeCover", "Remove the cover photo"],
  ["GET", "/payout/banks", "authed", {}, "VendorController.payoutBanks", "Banks and Mobile Money providers for payouts (used by the vendor application too)"],
  ["PUT", "/vendor/payout", "vendor", VO, "VendorController.setPayout", "Set the payout account (+ currentPassword). First account: live at once; changing a live one: waits for ChooLink's review"],
  ["DELETE", "/vendor/payout/pending", "vendor", VO, "VendorController.cancelPendingPayout", "Withdraw a payout change still waiting for review"],
  ["GET", "/vendor/staff", "vendor", VO, "VendorController.listStaff", "Staff members and invitations waiting for an answer"],
  ["POST", "/vendor/staff", "vendor", VO, "VendorController.addStaff", "Invite someone as staff by phone (they must accept; same answer whether or not the number has an account)"],
  ["DELETE", "/vendor/staff/invites/[id]", "vendor", VO, "VendorController.cancelStaffInvite", "Cancel an invitation"],
  ["DELETE", "/vendor/staff/[id]", "vendor", VO, "VendorController.removeStaff", "Remove a staff member"],
  ["GET", "/vendor/analytics", "vendor", V, "AnalyticsController.vendor", "Sales analytics (?period=today|week|month|last30, or custom with from/to)"],
  ["GET", "/vendor/payouts", "vendor", VO, "AnalyticsController.vendorPayouts", "Real payout statuses from Paystack: waiting / pending (expected date) / paid out / refund deductions / blocked, with updatedAt (?period=…)"],
  ["GET", "/vendor/analytics/orders.csv", "vendor", VO, "AnalyticsController.vendorOrdersCsv", "Orders export (CSV)"],

  // ── vendor menu ──
  ["GET", "/vendor/meals", "vendor", V, "MenuController.list", "Menu"],
  ["POST", "/vendor/meals", "vendor", V, "MenuController.create", "Add a meal with extras"],
  ["GET", "/vendor/meals/[id]", "vendor", V, "MenuController.get", "Meal detail"],
  ["PATCH", "/vendor/meals/[id]", "vendor", V, "MenuController.update", "Edit a meal (extras are synced)"],
  ["DELETE", "/vendor/meals/[id]", "vendor", V, "MenuController.archive", "Archive a meal"],
  ["POST", "/vendor/meals/[id]/restore", "vendor", V, "MenuController.restore", "Restore an archived meal"],
  ["PATCH", "/vendor/meals/[id]/availability", "vendor", V, "MenuController.setAvailability", "Mark available / sold out"],
  ["PATCH", "/vendor/meals/[id]/extras/[extraId]/availability", "vendor", V, "MenuController.setExtraAvailability", "Mark an extra available / sold out"],
  ["PATCH", "/vendor/meals/[id]/extras/[extraId]/options/[optionId]/availability", "vendor", V, "MenuController.setOptionAvailability", "Mark one price option of an extra available / sold out"],
  ["POST", "/vendor/meals/[id]/images", "vendor", V, "MenuController.addImage", "Add a photo (multipart: image), max 3"],
  ["DELETE", "/vendor/meals/[id]/images/[imageId]", "vendor", V, "MenuController.removeImage", "Remove a photo"],
  ["PUT", "/vendor/meals/[id]/images/order", "vendor", V, "MenuController.reorderImages", "Reorder photos (first = cover)"],

  // ── vendor orders ──
  ["GET", "/vendor/orders", "vendor", { suspended: true }, "OrderController.vendorList", "Incoming and past orders. Filters: status, bucket, from/to, date (YYYY-MM-DD business day), q (search: daily number, reference, name on the order, meal)"],
  ["GET", "/vendor/orders/[id]", "vendor", { suspended: true }, "OrderController.vendorGet", "Order detail"],
  ["POST", "/vendor/orders/[id]/accept", "vendor", { verified: true }, "OrderController.accept", "Accept a paid order"],
  ["POST", "/vendor/orders/[id]/reject", "vendor", VS, "OrderController.reject", "Reject a paid order (refunds the customer)"],
  ["POST", "/vendor/orders/[id]/cancel", "vendor", VS, "OrderController.vendorCancel", "Cancel an accepted order (refunds the customer)"],
  ["POST", "/vendor/orders/[id]/cancellation", "vendor", VS, "OrderController.decideCancellation", "Approve or decline a customer's cancellation request"],
  ["POST", "/vendor/orders/[id]/preparing", "vendor", VS, "OrderController.preparing", "Mark preparing"],
  ["POST", "/vendor/orders/[id]/ready", "vendor", VS, "OrderController.ready", "Mark ready for pickup / dispatch"],
  ["POST", "/vendor/orders/[id]/dispatch", "vendor", VS, "OrderController.dispatch", "Send out for delivery with the delivery guy's name and phone (both get each other's details by SMS)"],
  ["POST", "/vendor/orders/[id]/attempt-failed", "vendor", VS, "OrderController.attemptFailed", "Record a failed delivery attempt"],
  ["POST", "/vendor/orders/[id]/redispatch", "vendor", VS, "OrderController.redispatch", "Send out again after a failed attempt"],
  ["POST", "/vendor/orders/[id]/complete", "vendor", VS, "OrderController.complete", "Pickup: complete with the 2-digit collection code (body: code, optional orderNumber, which must match this order)"],
  ["POST", "/vendor/orders/[id]/delivered", "vendor", VS, "OrderController.delivered", "Delivery: mark the order delivered"],

  // ── delivery guy (link from his SMS, no account) ──
  ["GET", "/delivery/[token]", "public", {}, "OrderController.deliveryView", "Delivery guy's page: buyer's name, phone and directions"],
  ["POST", "/delivery/[token]/delivered", "public", {}, "OrderController.deliveryDone", "Delivery guy marks the order delivered"],

  // ── customer orders ──
  ["POST", "/orders/quote", "authed", {}, "OrderController.quote", "Price a cart (no order is created)"],
  ["POST", "/orders", "authed", {}, "OrderController.create", "Place an order (SELF, PAY_FOR_ME or COMMUNITY)"],
  ["GET", "/orders", "authed", {}, "OrderController.list", "My orders"],
  ["GET", "/orders/[id]", "authed", {}, "OrderController.get", "Order detail (pickup: 2-digit collection code once paid; delivery: the delivery guy's name and phone once sent out)"],
  ["POST", "/orders/[id]/received", "authed", {}, "OrderController.received", "Delivery: the buyer confirms the food arrived"],
  ["POST", "/orders/[id]/pay", "authed", {}, "OrderController.pay", "Start Paystack payment (returns authorizationUrl)"],
  ["PATCH", "/orders/[id]/items", "authed", {}, "OrderController.updateItems", "Change quantities/extras of the meals already in an unpaid order, or remove one (never add new meals); refused while someone is paying"],
  ["PATCH", "/orders/[id]/delivery", "authed", {}, "OrderController.updateDelivery", "Change delivery details before acceptance"],
  ["POST", "/orders/[id]/cancel", "authed", {}, "OrderController.cancel", "Cancel (or request cancellation after acceptance). An unpaid community request or Pay for Me link is taken down with it"],
  ["GET", "/payments/[reference]", "public", {}, "PaymentController.publicStatus", "Payment result for the Paystack return page (verifies); includes payer-safe refunds[] for this payment"],

  // ── Pay for Me / community ──
  ["GET", "/pay/[token]", "public", {}, "CommunityController.payLinkView", "Open a Pay for Me link"],
  ["POST", "/pay/[token]", "optional", {}, "CommunityController.payLinkPay", "Pay through a Pay for Me link (guest or signed in)"],
  ["GET", "/community", "public", {}, "CommunityController.feed", "Open community meal requests"],
  ["GET", "/community/[id]", "public", {}, "CommunityController.detail", "Community request detail"],
  ["POST", "/community/[id]/contribute", "optional", {}, "CommunityController.contribute", "Pay for a community request (guest or signed in)"],
  ["POST", "/community/[id]/report", "authed", {}, "CommunityController.report", "Report a community request"],
  ["POST", "/orders/[id]/thank-you", "authed", {}, "CommunityController.thankYou", "Thank whoever paid for this order (Pay for Me / community)"],
  ["GET", "/community/thank-you", "authed", {}, "CommunityController.thankYousReceived", "Thank-you messages I received"],

  // ── notifications ──
  ["GET", "/notifications", "authed", {}, "NotificationController.list", "In-app notifications"],
  ["GET", "/notifications/unread-count", "authed", {}, "NotificationController.unreadCount", "Unread count"],
  ["POST", "/notifications/[id]/read", "authed", {}, "NotificationController.markRead", "Mark one read"],
  ["POST", "/notifications/read-all", "authed", {}, "NotificationController.markAllRead", "Mark all read"],
  ["GET", "/push/config", "authed", {}, "NotificationController.pushConfig", "Web push public key and status"],
  ["POST", "/push/subscriptions", "authed", {}, "NotificationController.subscribe", "Register this browser for push"],
  ["GET", "/push/subscriptions", "authed", {}, "NotificationController.devices", "My push devices"],
  ["DELETE", "/push/subscriptions/[id]", "authed", {}, "NotificationController.removeDevice", "Remove a push device"],
  ["POST", "/push/unsubscribe", "authed", {}, "NotificationController.unsubscribe", "Unregister this browser (by endpoint)"],
  ["POST", "/push/test", "authed", {}, "NotificationController.test", "Send a test push to my devices"],

  // ── admin ──
  ["GET", "/admin/push/health", "admin", A("SETTINGS_MANAGE"), "NotificationController.health", "Push delivery health"],
  ["GET", "/admin/analytics", "admin", A("ANALYTICS_VIEW"), "AnalyticsController.platform", "Platform analytics"],
  ["GET", "/admin/payouts", "admin", A("PAYMENTS_MANAGE"), "AnalyticsController.adminPayouts", "Payouts needing attention (blocked / failed / pending) and refunds awaiting Paystack's deduction figures"],
  ["POST", "/admin/payouts/sync", "admin", A("PAYMENTS_MANAGE"), "AnalyticsController.adminPayoutsSync", "Refresh the copy of Paystack's payouts now"],
  ["GET", "/admin/vendors/[id]/payouts", "admin", A("PAYMENTS_MANAGE"), "AnalyticsController.adminVendorPayouts", "One vendor's payout statuses (?period=…)"],
  ["GET", "/admin/analytics/vendors/[id]", "admin", A("ANALYTICS_VIEW"), "AnalyticsController.adminVendorAnalytics", "One vendor's analytics"],
  ["GET", "/admin/reports/orders.csv", "admin", A("REPORTS_EXPORT"), "AnalyticsController.ordersCsv", "All orders (CSV)"],
  ["GET", "/admin/reports/commission.csv", "admin", A("REPORTS_EXPORT"), "AnalyticsController.commissionCsv", "Commission by vendor (CSV)"],
  ["GET", "/admin/vendor-balances", "admin", A("PAYMENTS_VIEW"), "AnalyticsController.vendorBalances", "Vendors who owe after refunds: amount, since, repay-by, paused or not (?onHold=true, ?overdue=true, ?vendorId=)"],

  ["GET", "/admin/users", "admin", A("USERS_VIEW"), "AdminController.listUsers", "Accounts (?kind=customer|vendor|admin)"],
  ["GET", "/admin/users/[id]", "admin", A("USERS_VIEW"), "AdminController.getUser", "Account detail"],
  ["POST", "/admin/users/[id]/deactivate", "admin", A("USERS_MANAGE"), "AdminController.deactivateUser", "Deactivate an account"],
  ["POST", "/admin/users/[id]/reactivate", "admin", A("USERS_MANAGE"), "AdminController.reactivateUser", "Reactivate an account"],
  ["GET", "/admin/roles", "admin", A("STAFF_MANAGE"), "AdminController.roles", "Administrator roles"],
  ["GET", "/admin/permissions", "admin", A("STAFF_MANAGE"), "AdminController.permissions", "Permission catalogue"],
  ["POST", "/admin/admins", "admin", A("STAFF_MANAGE"), "AdminController.createAdmin", "Invite an administrator (activation email)"],
  ["POST", "/admin/admins/[id]/resend-activation", "admin", A("STAFF_MANAGE"), "AdminController.resendActivation", "Email a new activation link"],
  ["PUT", "/admin/admins/[id]/roles", "admin", A("STAFF_MANAGE"), "AdminController.setRoles", "Replace an administrator's roles"],

  ["GET", "/admin/vendors", "admin", A("VENDORS_VIEW"), "AdminController.listVendors", "Vendors and applications"],
  ["GET", "/admin/vendors/[id]", "admin", A("VENDORS_VIEW"), "AdminController.getVendor", "Vendor detail"],
  ["POST", "/admin/vendors/[id]/approve", "admin", A("VENDORS_MANAGE"), "AdminController.approveVendor", "Approve (also sets up the payout subaccount)"],
  ["POST", "/admin/vendors/[id]/reject", "admin", A("VENDORS_MANAGE"), "AdminController.rejectVendor", "Reject an application"],
  ["POST", "/admin/vendors/[id]/request-changes", "admin", A("VENDORS_MANAGE"), "AdminController.requestVendorChanges", "Ask the applicant for changes"],
  ["POST", "/admin/vendors/[id]/payout-change", "admin", A("VENDORS_MANAGE"), "AdminController.decidePayoutChange", "Approve or reject a pending payout account change ({ approve, note })"],
  ["PATCH", "/admin/vendors/[id]/order-sms", "admin", A("VENDORS_MANAGE"), "AdminController.setVendorOrderSms", "Stop or allow new-order SMS for one store ({ blocked, reason })"],
  ["POST", "/admin/vendors/[id]/suspend", "admin", A("VENDORS_MANAGE"), "AdminController.suspendVendor", "Suspend a vendor"],
  ["POST", "/admin/vendors/[id]/reactivate", "admin", A("VENDORS_MANAGE"), "AdminController.reactivateVendor", "Lift a suspension"],
  ["POST", "/admin/vendors/[id]/payout/retry", "admin", A("VENDORS_MANAGE"), "AdminController.retryPayout", "Retry the Paystack subaccount setup"],
  ["PUT", "/admin/vendors/[id]/commission", "admin", A("VENDORS_MANAGE", "SETTINGS_MANAGE"), "AdminController.setCommission", "Vendor-specific commission (null = platform rate)"],
  ["POST", "/admin/vendors/[id]/waive-debt", "admin", A("PAYMENTS_MANAGE"), "AdminController.waiveDebt", "Forgive money a vendor owes after a refund ({ amountGhs?, reason }); omit amountGhs to forgive all of it. Not a repayment: no thank-you is sent"],
  ["PATCH", "/admin/vendors/[id]/test-vendor", "admin", A("VENDORS_MANAGE"), "AdminController.setTestVendor", "Mark a store as a test store ({ isTestVendor }): its payout problems are not alerted"],
  ["POST", "/admin/vendors/[id]/recovery-payments", "admin", A("PAYMENTS_MANAGE"), "AdminController.recordRecoveryPayment", "Record money a vendor paid back ({ amountGhs, note }); reopens a paused store once cleared"],

  ["GET", "/admin/categories", "admin", A("CATALOG_MANAGE"), "AdminController.categories", "Categories"],
  ["POST", "/admin/categories", "admin", A("CATALOG_MANAGE"), "AdminController.createCategory", "Add a category"],
  ["PATCH", "/admin/categories/[id]", "admin", A("CATALOG_MANAGE"), "AdminController.updateCategory", "Edit a category"],
  ["POST", "/admin/categories/[id]/image", "admin", A("CATALOG_MANAGE"), "AdminController.categoryImage", "Category image (multipart: image)"],
  ["GET", "/admin/promotions", "admin", A("CATALOG_MANAGE"), "AdminController.promotions", "Featured meals and vendors"],
  ["POST", "/admin/promotions", "admin", A("CATALOG_MANAGE"), "AdminController.createPromotion", "Feature a meal or vendor"],
  ["PUT", "/admin/promotions/[id]", "admin", A("CATALOG_MANAGE"), "AdminController.updatePromotion", "Edit a promotion"],
  ["DELETE", "/admin/promotions/[id]", "admin", A("CATALOG_MANAGE"), "AdminController.deletePromotion", "Remove a promotion"],

  ["GET", "/admin/orders", "admin", A("ORDERS_VIEW"), "OrderController.adminList", "All orders"],
  ["GET", "/admin/orders/[id]", "admin", A("ORDERS_VIEW"), "OrderController.adminGet", "Order detail with events, payments, refunds"],
  ["POST", "/admin/orders/[id]/cancel", "admin", A("ORDERS_MANAGE"), "OrderController.adminCancel", "Cancel and refund"],
  ["POST", "/admin/orders/[id]/complete", "admin", A("ORDERS_MANAGE"), "OrderController.adminComplete", "Complete without a handover code (dispute resolution)"],
  ["POST", "/admin/orders/[id]/reset-handover", "admin", A("ORDERS_MANAGE"), "OrderController.adminResetHandover", "Unlock pickup collection after too many wrong codes"],

  ["GET", "/admin/payments", "admin", A("PAYMENTS_VIEW"), "PaymentController.adminPayments", "Payments"],
  ["POST", "/admin/payments/[reference]/verify", "admin", A("PAYMENTS_MANAGE"), "PaymentController.adminVerify", "Re-check a payment with Paystack"],
  ["POST", "/admin/payments/[reference]/clear-review", "admin", A("PAYMENTS_MANAGE"), "PaymentController.adminClearReview", "Mark a flagged payment as reviewed"],
  ["GET", "/admin/refunds", "admin", A("PAYMENTS_VIEW"), "PaymentController.adminRefunds", "Refunds (?status=PENDING_APPROVAL|REQUESTED|PROCESSING|COMPLETED|FAILED|NEEDS_ATTENTION, ?open=true, ?overdue=true, ?dueSoon=true, ?orderId=)"],
  ["GET", "/admin/refunds/summary", "admin", A("PAYMENTS_VIEW"), "PaymentController.adminRefundSummary", "Needs-attention counts: to approve, failed, late, due soon"],
  ["GET", "/admin/refunds/[id]", "admin", A("PAYMENTS_VIEW"), "PaymentController.adminRefund", "One refund with order, vendor, payer and allowed actions"],
  ["POST", "/admin/refunds/[id]/approve", "admin", A("PAYMENTS_MANAGE"), "PaymentController.adminApproveRefund", "Approve a refund and send it to Paystack"],
  ["POST", "/admin/refunds/[id]/retry", "admin", A("PAYMENTS_MANAGE"), "PaymentController.adminRetryRefund", "Retry a failed refund"],
  ["POST", "/admin/refunds/[id]/completed-manually", "admin", A("PAYMENTS_MANAGE"), "PaymentController.adminRefundDoneManually", "Record a refund paid outside Paystack (also for one waiting for approval)"],

  ["GET", "/admin/community", "admin", A("COMMUNITY_MODERATE"), "CommunityController.adminList", "Community requests"],
  ["GET", "/admin/community/reports", "admin", A("COMMUNITY_MODERATE"), "CommunityController.adminReports", "Open reports"],
  ["GET", "/admin/community/[id]", "admin", A("COMMUNITY_MODERATE"), "CommunityController.adminDetail", "Request detail with reports"],
  ["POST", "/admin/community/[id]/moderate", "admin", A("COMMUNITY_MODERATE"), "CommunityController.adminModerate", "Hide, restore or remove"],

  ["GET", "/admin/settings", "admin", A("SETTINGS_MANAGE"), "AdminController.settings", "Platform settings"],
  ["GET", "/admin/policies/vendor-refund", "admin", A("VENDORS_VIEW"), "PolicyController.adminHistory", "Vendor refund policy versions, acceptances, vendors yet to accept"],
  ["POST", "/admin/policies/vendor-refund", "admin", A("SETTINGS_MANAGE"), "PolicyController.adminPublish", "Publish a new version ({ title, summary, body }); vendors are asked to accept it"],
  ["PUT", "/admin/settings/[key]", "admin", A("SETTINGS_MANAGE"), "AdminController.updateSetting", "Change a setting ({ value })"],
  ["GET", "/admin/audit-logs", "admin", A("AUDIT_VIEW"), "AdminController.auditLogs", "Audit log"],
  ["GET", "/admin/audit-logs/[id]", "admin", A("AUDIT_VIEW"), "AdminController.auditLog", "Audit entry with old/new values"],
];
