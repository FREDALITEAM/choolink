/**
 * Administrator permission codes (rows of the `permissions` table, seeded by scripts/seeds).
 * Customers need no permission (every active account is a customer). Vendor access comes from vendor_members (OWNER / STAFF).
 */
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

export const PERMISSION_CATALOG: { code: PermissionCode; name: string; group: string; groupLabel: string; groupOrder: number }[] = [
  { code: Permission.DASHBOARD_VIEW, name: "See the admin overview", group: "overview", groupLabel: "Overview & analytics", groupOrder: 1 },
  { code: Permission.ANALYTICS_VIEW, name: "See platform analytics", group: "overview", groupLabel: "Overview & analytics", groupOrder: 1 },
  { code: Permission.REPORTS_EXPORT, name: "Download reports (CSV)", group: "overview", groupLabel: "Overview & analytics", groupOrder: 1 },
  { code: Permission.USERS_VIEW, name: "See customer accounts", group: "users", groupLabel: "Customers", groupOrder: 2 },
  { code: Permission.USERS_MANAGE, name: "Deactivate and reactivate accounts", group: "users", groupLabel: "Customers", groupOrder: 2 },
  { code: Permission.VENDORS_VIEW, name: "See vendors and applications", group: "vendors", groupLabel: "Vendors", groupOrder: 3 },
  { code: Permission.VENDORS_MANAGE, name: "Approve, suspend and configure vendors", group: "vendors", groupLabel: "Vendors", groupOrder: 3 },
  { code: Permission.CATALOG_MANAGE, name: "Manage categories and featured listings", group: "catalog", groupLabel: "Marketplace", groupOrder: 4 },
  { code: Permission.ORDERS_VIEW, name: "See all orders", group: "orders", groupLabel: "Orders", groupOrder: 5 },
  { code: Permission.ORDERS_MANAGE, name: "Cancel orders and resolve handovers", group: "orders", groupLabel: "Orders", groupOrder: 5 },
  { code: Permission.PAYMENTS_VIEW, name: "See payments, refunds and vendor balances", group: "payments", groupLabel: "Payments", groupOrder: 6 },
  { code: Permission.PAYMENTS_MANAGE, name: "Issue and retry refunds, record vendor repayments", group: "payments", groupLabel: "Payments", groupOrder: 6 },
  { code: Permission.COMMUNITY_MODERATE, name: "Moderate community requests and reports", group: "community", groupLabel: "Community", groupOrder: 7 },
  { code: Permission.SETTINGS_MANAGE, name: "Change platform settings (commission, time limits)", group: "platform", groupLabel: "Platform", groupOrder: 8 },
  { code: Permission.STAFF_MANAGE, name: "Manage administrator accounts", group: "platform", groupLabel: "Platform", groupOrder: 8 },
  { code: Permission.AUDIT_VIEW, name: "See the audit log", group: "platform", groupLabel: "Platform", groupOrder: 8 },
  { code: Permission.MESSAGES_SEND, name: "Send messages to administrators, vendors and customers (email, SMS, push)", group: "messages", groupLabel: "Messages", groupOrder: 9 },
  { code: Permission.FINANCE_VIEW, name: "See revenue, expenses and profit", group: "finance", groupLabel: "Finance", groupOrder: 10 },
  { code: Permission.EXPENSES_RECORD, name: "Record ChooLink expenses (super administrators approve them)", group: "finance", groupLabel: "Finance", groupOrder: 10 },
];

/** System administrator roles (seeded). New roles can be added later without code changes to the permission checks. */
export const RoleCode = {
  SUPER_ADMIN: "SUPER_ADMIN",
  OPERATIONS_ADMIN: "OPERATIONS_ADMIN",
  FINANCE: "FINANCE",
  SUPPORT: "SUPPORT",
} as const;

const ALL = Object.values(Permission);
export const ROLE_CATALOG: { code: string; name: string; description: string; permissions: readonly PermissionCode[] }[] = [
  { code: RoleCode.SUPER_ADMIN, name: "Super administrator", description: "Everything, including administrator accounts and platform settings.", permissions: ALL },
  {
    code: RoleCode.OPERATIONS_ADMIN, name: "Operations administrator", description: "Runs the marketplace day to day: vendors, orders, payments, community.",
    permissions: ALL.filter((p) => p !== Permission.STAFF_MANAGE && p !== Permission.SETTINGS_MANAGE),
  },
  {
    code: RoleCode.FINANCE, name: "Finance", description: "Payments, refunds, vendor balances and reports.",
    permissions: [Permission.DASHBOARD_VIEW, Permission.ANALYTICS_VIEW, Permission.REPORTS_EXPORT, Permission.FINANCE_VIEW, Permission.EXPENSES_RECORD, Permission.VENDORS_VIEW, Permission.ORDERS_VIEW, Permission.PAYMENTS_VIEW, Permission.PAYMENTS_MANAGE, Permission.AUDIT_VIEW],
  },
  {
    code: RoleCode.SUPPORT, name: "Customer support", description: "Helps customers and vendors with orders; moderates the community.",
    permissions: [Permission.DASHBOARD_VIEW, Permission.USERS_VIEW, Permission.VENDORS_VIEW, Permission.ORDERS_VIEW, Permission.ORDERS_MANAGE, Permission.PAYMENTS_VIEW, Permission.COMMUNITY_MODERATE],
  },
];
