// mirrors the Permission constants in lib/auth/permissions.ts of the backend
export const Permission = {
  DASHBOARD_VIEW: "admin.dashboard.view",
  ANALYTICS_VIEW: "admin.analytics.view",
  REPORTS_EXPORT: "admin.reports.export",
  USERS_VIEW: "admin.users.view",
  USERS_MANAGE: "admin.users.manage",
  VENDORS_VIEW: "admin.vendors.view",
  VENDORS_MANAGE: "admin.vendors.manage",
  CATALOG_MANAGE: "admin.catalog.manage",
  ORDERS_VIEW: "admin.orders.view",
  ORDERS_MANAGE: "admin.orders.manage",
  PAYMENTS_VIEW: "admin.payments.view",
  PAYMENTS_MANAGE: "admin.payments.manage",
  COMMUNITY_MODERATE: "admin.community.moderate",
  SETTINGS_MANAGE: "admin.settings.manage",
  STAFF_MANAGE: "admin.staff.manage",
  AUDIT_VIEW: "admin.audit.view",
  MESSAGES_SEND: "admin.messages.send",
  FINANCE_VIEW: "admin.finance.view",
  EXPENSES_RECORD: "admin.expenses.record",
} as const;

export type PermissionCode = (typeof Permission)[keyof typeof Permission];

export const hasPermission = (permissions: readonly string[], perm: PermissionCode) =>
  permissions.includes(perm);
