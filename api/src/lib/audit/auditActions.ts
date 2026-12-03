/**
 * Registry of audit action names (audit_logs.action). Dotted lower-case names match the database CHECK constraint
 * ^[a-z0-9]+([._][a-z0-9]+)*$ . Keeping them here avoids typos silently producing unqueryable audit rows.
 */
export const AuditCategory = {
  AUTHENTICATION: "AUTHENTICATION",
  SECURITY: "SECURITY",
  ACCOUNT: "ACCOUNT",
  VENDOR: "VENDOR",
  MENU: "MENU",
  ORDER: "ORDER",
  PAYMENT: "PAYMENT",
  COMMUNITY: "COMMUNITY",
  PLATFORM: "PLATFORM",
  SYSTEM: "SYSTEM",
} as const;
export type AuditCategoryName = (typeof AuditCategory)[keyof typeof AuditCategory];

export const AuditAction = {
  // authentication & sessions
  REGISTERED: "auth.register",
  PHONE_VERIFIED: "auth.phone_verified",
  LOGIN_SUCCESS: "auth.login_success",
  LOGIN_FAILED: "auth.login_failed",
  LOGOUT: "auth.logout",
  LOGOUT_ALL: "auth.logout_all",
  SESSION_REUSE_DETECTED: "auth.refresh_reuse_detected",
  PASSWORD_CHANGED: "auth.password_changed",
  PASSWORD_RESET_COMPLETED: "auth.password_reset_completed",
  ACCOUNT_ACTIVATED: "auth.account_activated",
  PHONE_CHANGED: "auth.phone_changed",
  // users & access
  USER_UPDATED: "user.update",
  USER_DEACTIVATED: "user.deactivate",
  USER_REACTIVATED: "user.reactivate",
  ADMIN_CREATED: "admin.create",
  ADMIN_ROLES_CHANGED: "admin.roles_change",
  ADMIN_ACTIVATION_RESENT: "admin.activation_resent",
  // vendors
  VENDOR_APPLIED: "vendor.apply",
  VENDOR_UPDATED: "vendor.update",
  VENDOR_RESUBMITTED: "vendor.resubmit",
  POLICY_ACCEPTED: "policy.accept",
  POLICY_PUBLISHED: "policy.publish",
  VENDOR_APPROVED: "vendor.approve",
  VENDOR_REJECTED: "vendor.reject",
  VENDOR_CHANGES_REQUESTED: "vendor.request_changes",
  VENDOR_SUSPENDED: "vendor.suspend",
  VENDOR_REACTIVATED: "vendor.reactivate",
  VENDOR_PAYOUT_CHANGED: "vendor.payout_change",
  VENDOR_PAYOUT_CHANGE_REQUESTED: "vendor.payout_change_requested",
  VENDOR_PAYOUT_CHANGE_DECIDED: "vendor.payout_change_decided",
  VENDOR_STAFF_INVITED: "vendor.staff_invited",
  VENDOR_STAFF_INVITE_ANSWERED: "vendor.staff_invite_answered",
  VENDOR_PAYOUT_ACTIVATED: "vendor.payout_activate",
  VENDOR_COMMISSION_CHANGED: "vendor.commission_change",
  VENDOR_AVAILABILITY_CHANGED: "vendor.availability_change",
  VENDOR_STAFF_ADDED: "vendor.staff_add",
  VENDOR_STAFF_REMOVED: "vendor.staff_remove",
  VENDOR_IMAGE_CHANGED: "vendor.image_change",
  VENDOR_RECOVERY_SETTLED: "vendor.recovery_settled",
  VENDOR_DEBT_HOLD: "vendor.debt_hold",
  VENDOR_DEBT_HOLD_LIFTED: "vendor.debt_hold_lifted",
  // menu & catalogue
  MEAL_CREATED: "meal.create",
  MEAL_UPDATED: "meal.update",
  MEAL_ARCHIVED: "meal.archive",
  CATEGORY_SAVED: "category.save",
  PROMOTION_SAVED: "promotion.save",
  // orders
  ORDER_CREATED: "order.create",
  EMAIL_VERIFIED: "auth.email_verified",
  ORDER_ITEMS_CHANGED: "order.items_change",
  ORDER_ACCEPTED: "order.accept",
  ORDER_REJECTED: "order.reject",
  ORDER_CANCELLED: "order.cancel",
  ORDER_COMPLETED: "order.complete",
  ORDER_HANDOVER_OVERRIDE: "order.handover_override",
  // payments
  PAYMENT_STARTED: "payment.start",
  PAYMENT_CONFIRMED: "payment.confirm",
  PAYMENT_FAILED: "payment.fail",
  PAYMENT_DUPLICATE: "payment.duplicate",
  REFUND_CREATED: "refund.create",
  REFUND_COMPLETED: "refund.complete",
  REFUND_FAILED: "refund.fail",
  REFUND_RETRIED: "refund.retry",
  REFUND_APPROVED: "refund.approve",
  // community
  COMMUNITY_HIDDEN: "community.hide",
  COMMUNITY_RESTORED: "community.restore",
  COMMUNITY_REMOVED: "community.remove",
  COMMUNITY_REPORT_HANDLED: "community.report_handled",
  // platform
  PLATFORM_SETTING_UPDATED: "platform_setting.update",
  REPORT_EXPORTED: "report.export",
  CRON_PURGE: "system.purge",
} as const;
export type AuditActionName = (typeof AuditAction)[keyof typeof AuditAction];
