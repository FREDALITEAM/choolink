"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgePercent,
  Activity,
  Banknote,
  ChartNoAxesCombined,
  ClipboardList,
  FileBarChart,
  FolderTree,
  History,
  LayoutDashboard,
  Landmark,
  Menu,
  MessagesSquare,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  Star,
  Store,
  UserCog,
  Users,
} from "lucide-react";
import { LazyAccountMenu } from "@/components/shared/lazy";
import { RefreshAppButton } from "@/components/shared/RefreshAppButton";
import { IconButton } from "@/components/ui/IconButton";
import { Logo } from "@/components/ui/Logo";
import { Sheet } from "@/components/ui/Sheet";
import { useAdmin } from "@/features/admin/AdminContext";
import { Permission, hasPermission, type PermissionCode } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { useAdminGet, useAdminRefundSummary } from "@/features/admin/data";
import { api } from "@/lib/api/client";
import type { AdminVendorBalancesDto } from "@/lib/api/types/admin";
import type { FinanceSummaryDto } from "@/lib/api/types/finance";
import type { NotificationDto } from "@/features/notifications/hooks";

type Item = {
  href: Route;
  label: string;
  icon: typeof Store;
  perm: PermissionCode;
  exact?: boolean;
};

// SCREENS.md "Admin": every console page and the permission that opens it.
const ITEMS: Item[] = [
  {
    href: "/admin" as Route,
    label: "Overview",
    icon: LayoutDashboard,
    perm: Permission.DASHBOARD_VIEW,
    exact: true,
  },
  { href: "/admin/vendors" as Route, label: "Vendors", icon: Store, perm: Permission.VENDORS_VIEW },
  { href: "/admin/reviews" as Route, label: "Reviews", icon: Star, perm: Permission.VENDORS_VIEW },
  {
    href: "/admin/reliability" as Route,
    label: "Reliability",
    icon: Activity,
    perm: Permission.VENDORS_VIEW,
  },
  {
    href: "/admin/orders" as Route,
    label: "Orders",
    icon: ClipboardList,
    perm: Permission.ORDERS_VIEW,
  },
  {
    href: "/admin/payments" as Route,
    label: "Payments",
    icon: Receipt,
    perm: Permission.PAYMENTS_VIEW,
  },
  {
    href: "/admin/payouts" as Route,
    label: "Payouts",
    icon: Landmark,
    perm: Permission.PAYMENTS_MANAGE,
  },
  {
    href: "/admin/refunds" as Route,
    label: "Refunds",
    icon: RotateCcw,
    perm: Permission.PAYMENTS_VIEW,
  },
  {
    href: "/admin/vendor-balances" as Route,
    label: "Vendors who owe",
    icon: Banknote,
    perm: Permission.PAYMENTS_VIEW,
  },
  {
    href: "/admin/community" as Route,
    label: "Community",
    icon: MessagesSquare,
    perm: Permission.COMMUNITY_MODERATE,
  },
  { href: "/admin/users" as Route, label: "Users", icon: Users, perm: Permission.USERS_VIEW },
  {
    href: "/admin/catalogue/categories" as Route,
    label: "Categories",
    icon: FolderTree,
    perm: Permission.CATALOG_MANAGE,
  },
  {
    href: "/admin/catalogue/promotions" as Route,
    label: "Promotions",
    icon: BadgePercent,
    perm: Permission.CATALOG_MANAGE,
  },
  {
    href: "/admin/reports" as Route,
    label: "Reports",
    icon: FileBarChart,
    perm: Permission.REPORTS_EXPORT,
  },
  { href: "/admin/team" as Route, label: "Team", icon: UserCog, perm: Permission.STAFF_MANAGE },
  {
    href: "/admin/settings" as Route,
    label: "Settings",
    icon: Settings,
    perm: Permission.SETTINGS_MANAGE,
    exact: true,
  },
  {
    href: "/admin/messages" as Route,
    label: "Messages",
    icon: MessagesSquare,
    perm: Permission.MESSAGES_SEND,
  },
  { href: "/admin/finance" as Route, label: "Finance", icon: ChartNoAxesCombined, perm: Permission.FINANCE_VIEW },
  { href: "/admin/expenses" as Route, label: "Expenses", icon: Receipt, perm: Permission.FINANCE_VIEW },
  {
    href: "/admin/settings/approvals" as Route,
    label: "Settings approvals",
    icon: ShieldCheck,
    perm: Permission.SETTINGS_MANAGE,
  },
  {
    href: "/admin/settings/vendor-refund-policy" as Route,
    label: "Refund policy",
    icon: ShieldCheck,
    perm: Permission.VENDORS_VIEW,
  },
  { href: "/admin/audit" as Route, label: "Audit log", icon: History, perm: Permission.AUDIT_VIEW },
];

const isActive = (item: Item, path: string) =>
  item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);

function NavList({
  items,
  attentionTotal,
  pausedVendorCount,
  financePendingCount,
  onNavigate,
}: {
  items: Item[];
  attentionTotal: number | null;
  pausedVendorCount: number | null;
  financePendingCount: number | null;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      {items.map((item) => {
        const current = isActive(item, pathname);
        return (
          <Link
            key={item.label}
            href={item.href}
            onClick={onNavigate}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              current
                ? "bg-white/10 text-white"
                : "text-white/80 hover:bg-white/5 hover:text-white",
            )}
          >
            <item.icon size={20} strokeWidth={1.75} aria-hidden />
            {item.label}
            {item.href === "/admin/refunds" && attentionTotal ? (
              <span
                aria-label={`${attentionTotal} refunds need attention`}
                className="ml-auto min-w-6 rounded-full bg-danger px-1.5 text-center text-[12px] leading-6 font-bold text-white tabular-nums"
              >
                {attentionTotal > 99 ? "99+" : attentionTotal}
              </span>
            ) : null}
            {item.href === "/admin/vendor-balances" && pausedVendorCount ? (
              <span
                aria-label={`${pausedVendorCount} paused stores`}
                className="ml-auto min-w-6 rounded-full bg-danger px-1.5 text-center text-[12px] leading-6 font-bold text-white tabular-nums"
              >
                {pausedVendorCount > 99 ? "99+" : pausedVendorCount}
              </span>
            ) : null}
            {(item.href === "/admin/finance" || item.href === "/admin/expenses") && financePendingCount ? (
              <span
                aria-label={`${financePendingCount} expenses waiting for your vote`}
                className="ml-auto min-w-6 rounded-full bg-warning px-1.5 text-center text-[12px] leading-6 font-bold text-navy tabular-nums"
              >
                {financePendingCount > 99 ? "99+" : financePendingCount}
              </span>
            ) : null}
            {current ? <span aria-hidden className="ml-auto h-5 w-1 rounded-full bg-gold" /> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Navy-900 sidebar from 1024px; below that a menu button opens the same list in a sheet. Items the role lacks are hidden. */
export function AdminShell({ children }: { children: ReactNode }) {
  const me = useAdmin();
  const [menuOpen, setMenuOpen] = useState(false);
  const items = ITEMS.filter((item) => hasPermission(me.permissions, item.perm));
  const refundSummary = useAdminRefundSummary(
    hasPermission(me.permissions, Permission.PAYMENTS_VIEW),
  );
  const pausedVendors = useAdminGet<AdminVendorBalancesDto>(
    "admin/vendor-balances",
    { onHold: true },
    hasPermission(me.permissions, Permission.PAYMENTS_VIEW),
  );
  const financeSummary = useAdminGet<FinanceSummaryDto>(
    "admin/finance/summary",
    undefined,
    hasPermission(me.permissions, Permission.FINANCE_VIEW),
  );
  const queryClient = useQueryClient();
  const alerts = useQuery({
    queryKey: ["admin", "refund-alert-notifications"],
    queryFn: ({ signal }) =>
      api.get<NotificationDto[]>("notifications", {
        query: { limit: 30 },
        signal,
      }),
    enabled:
      hasPermission(me.permissions, Permission.PAYMENTS_VIEW) ||
      hasPermission(me.permissions, Permission.FINANCE_VIEW),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const seenAlerts = useRef<Set<string> | null>(null);
  useEffect(() => {
    const current = alerts.data?.data
      .filter((notification) => notification.type === "ADMIN_ALERT")
      .map((notification) => notification.id);
    if (!current) return;
    if (seenAlerts.current && current.some((id) => !seenAlerts.current?.has(id))) {
      void queryClient.invalidateQueries({ queryKey: ["admin", "get", "admin/refunds/summary"] });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "get", "admin/vendor-balances"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "get", "admin/finance/summary"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "get", "admin/settings/changes"],
      });
    }
    seenAlerts.current = new Set(current);
  }, [alerts.data, queryClient]);
  const attentionTotal = refundSummary.data?.attentionTotal ?? null;
  const pausedVendorCount = pausedVendors.data?.items.length ?? null;
  const financePendingCount = financeSummary.data?.pendingExpenses.awaitingYourVote ?? null;

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-70 shrink-0 flex-col gap-6 overflow-y-auto overscroll-contain bg-brand-navy-deep p-4 lg:flex">
        <Link
          href="/admin"
          className="w-fit rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <Logo tone="white" />
        </Link>
        <NavList
          items={items}
          attentionTotal={attentionTotal}
          pausedVendorCount={pausedVendorCount}
          financePendingCount={financePendingCount}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="flex h-14 items-center gap-3 px-4 md:h-16 md:px-6 lg:px-8">
            <IconButton label="Open menu" className="lg:hidden" onClick={() => setMenuOpen(true)}>
              <Menu size={24} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <span className="flex items-center gap-2 text-[15px] font-semibold text-navy">
              <ShieldCheck size={20} strokeWidth={1.75} aria-hidden />
              Admin console
            </span>
            <div className="ml-auto flex items-center gap-1">
              <RefreshAppButton />
              <LazyAccountMenu />
            </div>
          </div>
        </header>
        <main className="flex flex-1 flex-col px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 lg:px-8">
          {children}
        </main>
      </div>

      <Sheet
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title="Admin console"
        className="bg-brand-navy-deep [&_button[aria-label=Close]]:text-white [&_h2]:text-white"
      >
        <div className="pb-4">
          <NavList
            items={items}
            attentionTotal={attentionTotal}
            pausedVendorCount={pausedVendorCount}
            financePendingCount={financePendingCount}
            onNavigate={() => setMenuOpen(false)}
          />
        </div>
      </Sheet>
    </div>
  );
}
