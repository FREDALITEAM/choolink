"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { Suspense, type ReactNode } from "react";
import { Home, Package, UserRound, Users, Compass } from "lucide-react";
import { SearchForm } from "@/components/customer/SearchForm";
import { LazyAccountMenu, LazyNotificationsBell } from "@/components/shared/lazy";
import { RefreshAppButton } from "@/components/shared/RefreshAppButton";
import { Logo } from "@/components/ui/Logo";
import { CartBar } from "@/features/cart/CartBar";
import { CartButton } from "@/features/cart/CartButton";
import { useHydrateCart } from "@/features/cart/hooks";
import { useCartStore } from "@/features/cart/store";
import { useMe } from "@/features/auth/hooks";
import { useUnreadCount } from "@/features/notifications/hooks";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useTitleBadge } from "@/lib/hooks/useTitleBadge";
import { cn } from "@/lib/utils";

const CartDrawer = dynamic(() => import("@/features/cart/CartDrawer").then((m) => m.CartDrawer), {
  ssr: false,
});
const CartConflictDialog = dynamic(
  () => import("@/features/cart/CartConflictDialog").then((m) => m.CartConflictDialog),
  { ssr: false },
);

/** The cart drawer and the "start a new order?" dialog load only when they open. */
function CartOverlays() {
  const drawerOpen = useCartStore((s) => s.drawerOpen);
  const conflict = useCartStore((s) => s.pending !== null);
  return (
    <>
      {conflict ? <CartConflictDialog /> : null}
      {drawerOpen ? <CartDrawer /> : null}
    </>
  );
}

/** "(3) ChooLink" in the tab while there are unread notifications. */
function UnreadTitle() {
  const me = useMe();
  useTitleBadge(useUnreadCount(Boolean(me.data)).data ?? 0);
  return null;
}

type NavItem = {
  href: Route;
  label: string;
  icon: typeof Home;
  matches: (path: string) => boolean;
};

const startsWith = (prefix: string) => (path: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

const NAV: NavItem[] = [
  { href: "/" as Route, label: "Home", icon: Home, matches: (p) => p === "/" },
  { href: "/explore" as Route, label: "Explore", icon: Compass, matches: startsWith("/explore") },
  {
    href: "/community" as Route,
    label: "Community",
    icon: Users,
    matches: startsWith("/community"),
  },
  { href: "/orders" as Route, label: "Orders", icon: Package, matches: startsWith("/orders") },
  { href: "/account" as Route, label: "Account", icon: UserRound, matches: startsWith("/account") },
];

function useNavItems() {
  const communityEnabled = useSetting("community.enabled", true);
  return NAV.filter((item) => communityEnabled || item.label !== "Community");
}

function DesktopNav() {
  const pathname = usePathname();
  const items = useNavItems().filter((item) => item.label !== "Home" && item.label !== "Account");

  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.matches(pathname) ? "page" : undefined}
          className={cn(
            "inline-flex h-11 items-center rounded-lg px-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
            item.matches(pathname) ? "bg-navy-100 text-navy" : "text-ink hover:bg-navy-50",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function BottomNav() {
  const pathname = usePathname();
  const items = useNavItems();

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul
        className="mx-auto grid max-w-lg"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const active = item.matches(pathname);
          return (
            <li key={item.label}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-0.5 text-[12px] leading-4 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset",
                  active ? "text-navy" : "text-ink-muted",
                )}
              >
                {active ? (
                  <span aria-hidden className="absolute top-0 h-1 w-8 rounded-b-full bg-gold" />
                ) : null}
                <item.icon size={24} strokeWidth={1.75} aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Mobile: top bar and a bottom nav. From 768px: a top nav with search, links, bell and account menu. */
export function CustomerShell({ children }: { children: ReactNode }) {
  useHydrateCart();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center gap-3 px-4 md:h-16 md:gap-6 md:px-6 lg:px-8">
          <Link
            href="/"
            className="shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <Logo />
          </Link>
          <div className="hidden flex-1 md:flex">
            <Suspense fallback={null}>
              <SearchForm />
            </Suspense>
          </div>
          <Suspense fallback={null}>
            <DesktopNav />
          </Suspense>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <RefreshAppButton />
            <CartButton />
            <LazyNotificationsBell />
            <LazyAccountMenu />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 pt-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:px-6 md:pt-6 md:pb-10 lg:px-8">
        {children}
      </main>

      <Suspense fallback={null}>
        <CartBar />
      </Suspense>
      <CartOverlays />
      <UnreadTitle />

      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  );
}
