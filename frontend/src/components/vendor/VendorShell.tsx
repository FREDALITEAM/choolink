"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  Ellipsis,
  Bell,
  LayoutDashboard,
  Landmark,
  HandCoins,
  Store,
  ShieldCheck,
  Users,
} from "lucide-react";
import { NewOrderAlerts } from "@/features/vendor/orders/NewOrderAlerts";
import { AlertRuntime } from "@/features/vendor/orders/AlertRuntime";
import { StoreStatusControl } from "@/features/vendor/StoreStatusControl";
import { LazyAccountMenu } from "@/components/shared/lazy";
import { LazyNotificationsBell } from "@/components/shared/lazy";
import { RefreshAppButton } from "@/components/shared/RefreshAppButton";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Logo } from "@/components/ui/Logo";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { sessionApi } from "@/lib/api/client";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useVendor } from "@/features/vendor/VendorContext";
import { useMyVendor, useVendorBalance } from "@/features/vendor/hooks";
import { formatGhs } from "@/lib/format/money";

type Item = {
  href: Route;
  label: string;
  icon: typeof Store;
  ownerOnly?: boolean;
  exact?: boolean;
};

const MAIN: Item[] = [
  { href: "/vendor" as Route, label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/vendor/orders" as Route, label: "Orders", icon: ClipboardList },
  { href: "/vendor/menu" as Route, label: "Menu", icon: ChefHat },
  { href: "/vendor/storefront" as Route, label: "Storefront", icon: Store },
];
const MORE: Item[] = [
  { href: "/vendor/analytics" as Route, label: "Analytics", icon: BarChart3 },
  { href: "/vendor/settings/payout" as Route, label: "Payout", icon: Landmark, ownerOnly: true },
  { href: "/vendor/balance" as Route, label: "What you owe", icon: HandCoins, ownerOnly: true },
  { href: "/vendor/settings/staff" as Route, label: "Staff", icon: Users, ownerOnly: true },
  { href: "/vendor/settings/refund-policy" as Route, label: "Refund policy", icon: ShieldCheck, ownerOnly: true },
  { href: "/vendor/settings/alerts" as Route, label: "Order alerts", icon: Bell },
];

const isActive = (item: Item, path: string) =>
  item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);

function WorkspaceSwitcher() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { vendors, active } = useVendor();
  if (vendors.length < 2) return null;

  async function choose(vendorId: string) {
    if (vendorId === active.id) return;
    try {
      await sessionApi.post("vendor", { body: { vendorId } });
      queryClient.removeQueries();
      router.refresh();
    } catch (error) {
      toast.error(error);
    }
  }

  return (
    <div className="w-full max-w-60 min-w-0">
      <label htmlFor="workspace" className="sr-only">
        Vendor workspace
      </label>
      <Select
        id="workspace"
        className="[&>span]:truncate"
        value={active.id}
        onValueChange={choose}
        options={vendors.map((v) => ({ value: v.id, label: v.name }))}
      />
    </div>
  );
}

export function VendorShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { vendors, active } = useVendor();
  const vendor = useMyVendor(active.id);
  const balance = useVendorBalance(active.id, active.role === "OWNER");
  const [moreOpen, setMoreOpen] = useState(false);
  const more = MORE.filter((item) => !item.ownerOnly || active.role === "OWNER");
  const moreActive = more.some((item) => isActive(item, pathname));
  const onHold = Boolean(vendor.data?.debtHold || balance.data?.onHold);
  const owed = balance.data?.owedGhs;

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-70 shrink-0 flex-col gap-5 overflow-y-auto overscroll-contain border-r border-line bg-white p-4 md:flex">
        <Link
          href="/"
          className="w-fit rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <Logo />
        </Link>
        <div className="flex flex-col gap-1 rounded-xl bg-navy-50 p-3">
          <p className="line-clamp-2 text-[15px] leading-5 font-semibold text-navy">
            {active.name}
          </p>
          <StatusBadge kind="vendor" status={active.status} className="w-fit" />
        </div>
        <nav aria-label="Vendor" className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-ink-muted uppercase">
            Manage
          </p>
          {MAIN.map((item) => {
            const current = isActive(item, pathname);
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                  current ? "bg-navy text-white shadow-card" : "text-ink hover:bg-navy-50",
                )}
              >
                <item.icon size={20} strokeWidth={1.75} aria-hidden />
                {item.label}
                {item.href === "/vendor/balance" && Number(owed ?? 0) > 0 ? (
                  <span aria-label="Outstanding balance" className="ml-auto size-2 rounded-full bg-gold" />
                ) : null}
                {current ? (
                  <span aria-hidden className="ml-auto h-5 w-1 rounded-full bg-gold" />
                ) : null}
              </Link>
            );
          })}
          {more.length > 0 ? (
            <>
              <p className="mt-4 px-3 pb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-ink-muted uppercase">
                Insights & settings
              </p>
              {more.map((item) => {
                const current = isActive(item, pathname);
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                      current ? "bg-navy text-white shadow-card" : "text-ink hover:bg-navy-50",
                    )}
                  >
                    <item.icon size={20} strokeWidth={1.75} aria-hidden />
                    {item.label}
                    {current ? (
                      <span aria-hidden className="ml-auto h-5 w-1 rounded-full bg-gold" />
                    ) : null}
                  </Link>
                );
              })}
            </>
          ) : null}
        </nav>
        <footer className="mt-auto border-t border-line pt-3">
          <Link
            href={"/vendor-refund-policy" as Route}
            className="px-3 text-[13px] font-semibold text-ink-muted underline"
          >
            Vendor refund policy
          </Link>
        </footer>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-white pt-[env(safe-area-inset-top)]">
          <div className="flex h-14 items-center gap-3 px-4 md:h-16 md:px-6 lg:px-8">
            <Link
              href={"/vendor" as Route}
              className="shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:hidden"
            >
              <Logo variant="symbol" title="Vendor overview" />
            </Link>
            <WorkspaceSwitcher />
            <p
              className={cn(
                "line-clamp-1 text-[15px] font-semibold text-navy md:hidden",
                vendors.length > 1 && "hidden",
              )}
            >
              {active.name}
            </p>
            <div className="hidden md:block">
              <StoreStatusControl />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <RefreshAppButton />
              <LazyNotificationsBell allHref={"/vendor/notifications" as Route} vendorId={active.id} />
              <LazyAccountMenu />
            </div>
          </div>
          <div className="flex px-4 pb-2 md:hidden">
            <StoreStatusControl />
          </div>
        </header>
        {onHold ? (
          <div
            role="alert"
            className="border-b border-danger/30 bg-danger-50 px-4 py-3 text-[14px] leading-5 text-danger md:px-6 lg:px-8"
          >
            <Link href={"/vendor/balance" as Route} className="font-semibold underline">
              {owed !== undefined
                ? `Your store is paused: you owe ${formatGhs(owed)} after refunds. Repay to reopen.`
                : active.role === "OWNER"
                  ? "Your store is paused after refunds. View your balance to repay and reopen."
                  : "Your store is paused after refunds. Ask the owner to repay to reopen."}
            </Link>
          </div>
        ) : null}
        <AlertRuntime key={`runtime-${active.id}`} />
        <NewOrderAlerts key={active.id} />
        <main className="flex flex-1 flex-col px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:pt-6 md:pb-10 lg:px-8">
          {children}
        </main>
      </div>

      <nav
        aria-label="Vendor"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid grid-cols-5">
          {MAIN.map((item) => {
            const current = isActive(item, pathname);
            return (
              <li key={item.label}>
                <Link
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "relative flex h-16 flex-col items-center justify-center gap-0.5 text-[12px] leading-4 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset",
                    current ? "text-navy" : "text-ink-muted",
                  )}
                >
                  {current ? (
                    <span aria-hidden className="absolute top-0 h-1 w-8 rounded-b-full bg-gold" />
                  ) : null}
                  <item.icon size={24} strokeWidth={1.75} aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={cn(
                "relative flex h-16 w-full flex-col items-center justify-center gap-0.5 text-[12px] leading-4 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset",
                moreActive ? "text-navy" : "text-ink-muted",
              )}
            >
              {moreActive ? (
                <span aria-hidden className="absolute top-0 h-1 w-8 rounded-b-full bg-gold" />
              ) : null}
              <Ellipsis size={24} strokeWidth={1.75} aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="More">
        <ul className="flex flex-col gap-1 pb-4">
          {more.map((item) => (
            <li key={item.label}>
              <Link
                href={item.href}
                onClick={() => setMoreOpen(false)}
                aria-current={isActive(item, pathname) ? "page" : undefined}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-lg px-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                  isActive(item, pathname) ? "bg-navy-50 text-navy" : "text-ink hover:bg-navy-50",
                )}
              >
                <item.icon size={20} strokeWidth={1.75} aria-hidden />
                {item.label}
                {item.href === "/vendor/balance" && Number(owed ?? 0) > 0 ? (
                  <span aria-label="Outstanding balance" className="ml-auto size-2 rounded-full bg-gold" />
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
        <footer className="border-t border-line py-4">
          <Link
            href={"/vendor-refund-policy" as Route}
            onClick={() => setMoreOpen(false)}
            className="px-3 text-[14px] font-semibold text-navy underline"
          >
            Read the vendor refund policy
          </Link>
        </footer>
      </Sheet>
    </div>
  );
}
