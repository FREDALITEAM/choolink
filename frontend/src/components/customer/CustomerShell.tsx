"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { Suspense, useEffect, type ReactNode } from "react";
import { Home, Package, Search, UserRound, Users, Compass } from "lucide-react";
import { SearchForm } from "@/components/customer/SearchForm";
import { LazyAccountMenu, LazyNotificationsBell } from "@/components/shared/lazy";
import { BottomNav } from "@/components/shared/BottomNav";
import { PullToRefresh } from "@/components/shared/PullToRefresh";
import { PwaPrompts } from "@/components/shared/PwaPrompts";
import { RefreshAppButton } from "@/components/shared/RefreshAppButton";
import { Logo } from "@/components/ui/Logo";
import { Spinner } from "@/components/ui/Spinner";
import { ActiveOrderPill } from "@/features/orders/ActiveOrderPill";
import { CartBar } from "@/features/cart/CartBar";
import { CartButton } from "@/features/cart/CartButton";
import { useHydrateCart } from "@/features/cart/hooks";
import { useCartStore } from "@/features/cart/store";
import { useMe } from "@/features/auth/hooks";
import { useHydrateFavourites } from "@/features/favourites/hooks";
import { useUnreadCount } from "@/features/notifications/hooks";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useTitleBadge } from "@/lib/hooks/useTitleBadge";
import { syncAppBadge } from "@/lib/pwa/environment";
import { cn } from "@/lib/utils";

// The cart drawer and the "start a new order?" dialog stay out of the first page load, but their code is fetched in the
// background as soon as the browser is idle, so the first tap opens them at once instead of waiting for a download.
const loadCartDrawer = () => import("@/features/cart/CartDrawer");
const loadCartConflictDialog = () => import("@/features/cart/CartConflictDialog");

/** Shown only if someone taps before the background download finished: the tap is answered at once. */
function OverlayLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-brand-navy-deep/50 md:items-center dark:bg-black/70"
    >
      <div className="flex w-full items-center justify-center gap-3 rounded-t-2xl bg-surface-elevated p-6 text-[15px] font-semibold text-navy shadow-raised md:w-auto md:rounded-2xl md:px-8">
        <Spinner className="size-5" />
        {label}
      </div>
    </div>
  );
}

const CartDrawer = dynamic(() => loadCartDrawer().then((m) => m.CartDrawer), {
  ssr: false,
  loading: () => <OverlayLoading label="Opening your order…" />,
});
const CartConflictDialog = dynamic(
  () => loadCartConflictDialog().then((m) => m.CartConflictDialog),
  {
    ssr: false,
    loading: () => <OverlayLoading label="One moment…" />,
  },
);

/** The cart drawer and the "start a new order?" dialog: rendered when they open, their code preloaded while idle. */
function CartOverlays() {
  const drawerOpen = useCartStore((s) => s.drawerOpen);
  const conflict = useCartStore((s) => s.pending !== null);

  useEffect(() => {
    const preload = () => {
      void loadCartDrawer();
      void loadCartConflictDialog();
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(preload, { timeout: 3_000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(preload, 1_500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {conflict ? <CartConflictDialog /> : null}
      {drawerOpen ? <CartDrawer /> : null}
    </>
  );
}

/** "(3) ChooLink" in the tab and home-screen icon badge while there are unread notifications. */
function UnreadTitle() {
  const me = useMe();
  const unread = useUnreadCount(Boolean(me.data)).data ?? 0;
  useTitleBadge(unread);

  useEffect(() => {
    if (me.data) syncAppBadge(unread);
  }, [me.data, unread]);

  return null;
}

type NavItem = {
  href: Route;
  label: string;
  icon: typeof Home;
  matches: (path: string) => boolean;
};

const startsWithAny =
  (...prefixes: string[]) =>
  (path: string) =>
    prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

const NAV: NavItem[] = [
  { href: "/" as Route, label: "Home", icon: Home, matches: (p) => p === "/" },
  {
    href: "/explore" as Route,
    label: "Explore",
    icon: Compass,
    matches: startsWithAny("/explore", "/vendors", "/categories", "/meals"),
  },
  { href: "/orders" as Route, label: "Orders", icon: Package, matches: startsWithAny("/orders") },
  {
    href: "/community" as Route,
    label: "Community",
    icon: Users,
    matches: startsWithAny("/community"),
  },
  {
    href: "/account" as Route,
    label: "Account",
    icon: UserRound,
    matches: startsWithAny("/account", "/saved", "/thank-yous", "/notifications"),
  },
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

function MobileNav() {
  const pathname = usePathname();
  const items = useNavItems().map((item) => ({
    label: item.label,
    icon: item.icon,
    href: item.href,
    active: item.matches(pathname),
  }));
  return <BottomNav label="Main" items={items} />;
}

/** Mobile: top bar and a bottom nav. From 768px: a top nav with search, links, bell and account menu. */
export function CustomerShell({ children }: { children: ReactNode }) {
  useHydrateCart();
  useHydrateFavourites();

  return (
    <div className="flex min-h-dvh flex-col">
      <PullToRefresh />
      <header className="no-callout sticky top-0 z-30 border-b border-line bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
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
            <Link
              href="/explore"
              aria-label="Search meals and vendors"
              className="inline-flex size-11 items-center justify-center rounded-lg text-navy hover:bg-navy-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none md:hidden"
            >
              <Search size={22} strokeWidth={1.85} aria-hidden />
            </Link>
            <RefreshAppButton />
            <CartButton />
            <LazyNotificationsBell />
            <LazyAccountMenu hideTriggerOnMobile />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 pt-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-6 md:pt-6 md:pb-10 lg:px-8">
        {children}
      </main>

      <Suspense fallback={null}>
        <PwaPrompts area="customer" />
      </Suspense>
      <Suspense fallback={null}>
        <ActiveOrderPill />
      </Suspense>
      <Suspense fallback={null}>
        <CartBar />
      </Suspense>
      <CartOverlays />
      <UnreadTitle />

      <Suspense fallback={null}>
        <MobileNav />
      </Suspense>
    </div>
  );
}
