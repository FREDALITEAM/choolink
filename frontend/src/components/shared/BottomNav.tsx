"use client";

import Link from "next/link";
import type { Route } from "next";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { visualViewportBottomOffset } from "@/lib/hooks/visualViewport";
import { haptic } from "@/lib/pwa/environment";
import { cn } from "@/lib/utils";

export type BottomNavItem = {
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** A link, or a button (the vendor's "More" sheet). */
  href?: Route;
  onClick?: () => void;
  /** A count shown on the icon (new orders); hidden when 0. */
  badge?: number;
  /** What the badge counts, for screen readers: "new orders". */
  badgeLabel?: string;
};

/**
 * The mobile tab bar (hidden from 768px). It stays exactly 64px tall plus the safe area, because the cart bar and the
 * sticky action bars of several screens sit right above it. The active tab gets a navy pill behind its icon.
 */
export function BottomNav({ items, label }: { items: readonly BottomNavItem[]; label: string }) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    const visualViewport = window.visualViewport;
    if (!nav || !visualViewport) return;

    const root = document.documentElement;
    let scheduledFrame = 0;
    let lastOffset = Number.parseFloat(root.style.getPropertyValue("--mobile-viewport-bottom-offset")) || 0;
    const update = () => {
      scheduledFrame = 0;
      const offset = visualViewportBottomOffset(
        nav.getBoundingClientRect().bottom,
        lastOffset,
        visualViewport.height,
        visualViewport.offsetTop,
      );
      if (Math.abs(offset - lastOffset) < 0.5) return;
      lastOffset = offset;
      root.style.setProperty("--mobile-viewport-bottom-offset", `${offset}px`);
    };
    const scheduleUpdate = () => {
      if (scheduledFrame) return;
      scheduledFrame = window.requestAnimationFrame(update);
    };

    update();
    visualViewport.addEventListener("resize", scheduleUpdate);
    visualViewport.addEventListener("scroll", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });

    return () => {
      visualViewport.removeEventListener("resize", scheduleUpdate);
      visualViewport.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate);
      if (scheduledFrame) window.cancelAnimationFrame(scheduledFrame);
      root.style.removeProperty("--mobile-viewport-bottom-offset");
    };
  }, []);

  return (
    <nav
      ref={navRef}
      aria-label={label}
      className="no-callout fixed inset-x-0 bottom-[var(--mobile-viewport-bottom-offset,0px)] z-30 border-t border-line/70 bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(16,45,89,0.08)] md:hidden"
    >
      <ul
        className="mx-auto grid max-w-lg px-1"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => (
          <li key={item.label}>
            <Tab item={item} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Tab({ item }: { item: BottomNavItem }) {
  const { icon: Icon, active, badge } = item;
  const className = cn(
    "no-callout group flex h-16 w-full flex-col items-center justify-center gap-1 rounded-xl text-[11px] leading-[14px] tracking-[0.01em] transition-[color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset",
    active ? "font-bold text-navy" : "font-semibold text-ink-muted hover:text-navy",
  );
  const content = (
    <>
      <span className="relative grid h-8 w-14 place-items-center">
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full bg-brand-navy shadow-[0_4px_12px_rgba(16,45,89,0.25)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
            active ? "scale-100 opacity-100" : "scale-75 opacity-0",
          )}
        />
        <Icon
          size={22}
          strokeWidth={active ? 2.1 : 1.75}
          aria-hidden
          className={cn(
            "relative transition-[color,transform] duration-200 ease-out group-active:scale-90 motion-reduce:transition-none",
            active ? "text-white" : "text-current",
          )}
        />
        {badge ? (
          <span
            aria-hidden
            className="absolute -top-1 right-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gold px-1 text-[10px] leading-none font-extrabold text-brand-navy-deep tabular-nums ring-2 ring-surface"
          >
            {badge > 9 ? "9+" : badge}
          </span>
        ) : null}
      </span>
      <span className="max-w-full truncate px-0.5">{item.label}</span>
      {badge ? <span className="sr-only">{`, ${badge} ${item.badgeLabel ?? "new"}`}</span> : null}
    </>
  );

  if (item.href) {
    return (
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          haptic("light");
          if (item.href === "/") {
            try {
              sessionStorage.setItem("cl_buyer_landed", "1");
            } catch {
              // Ignore storage restrictions.
            }
          }
        }}
        className={className}
      >
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        haptic("light");
        item.onClick?.();
      }}
      aria-haspopup="dialog"
      className={className}
    >
      {content}
    </button>
  );
}
