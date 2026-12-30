"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { haptic, useIsStandalone } from "@/lib/pwa/environment";
import { cn } from "@/lib/utils";

const THRESHOLD = 68;
const MAX_PULL = 104;

/**
 * Native-style pull-to-refresh at the top of the screen for installed/touch devices, replacing the browser reload button.
 * Only activates when scrolled to the very top and dragging straight down outside modals or inputs.
 */
export function PullToRefresh() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const standalone = useIsStandalone();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (!standalone && !coarse) return;

    let startY: number | null = null;
    let startX: number | null = null;
    let tracking = false;
    let currentPull = 0;

    const canStart = (target: EventTarget | null) => {
      if (refreshing || window.scrollY > 2) return false;
      if (!(target instanceof Element)) return false;
      if (target.closest('[role="dialog"], [role="alertdialog"], input, textarea, select, [data-no-ptr]')) {
        return false;
      }
      // Don't hijack scrolling inside nested scrollable panels.
      let node: Element | null = target;
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        if (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          node.scrollHeight > node.clientHeight &&
          node.scrollTop > 0
        ) {
          return false;
        }
        node = node.parentElement;
      }
      return true;
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || !canStart(event.target)) {
        startY = null;
        startX = null;
        tracking = false;
        return;
      }
      startY = event.touches[0].clientY;
      startX = event.touches[0].clientX;
      tracking = false;
      currentPull = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (startY === null || startX === null || event.touches.length !== 1) return;
      const dy = event.touches[0].clientY - startY;
      const dx = event.touches[0].clientX - startX;

      if (!tracking) {
        if (dy < 10 || Math.abs(dx) > Math.abs(dy)) {
          if (dy < -8 || Math.abs(dx) > 12) {
            startY = null;
            startX = null;
          }
          return;
        }
        if (window.scrollY > 2) {
          startY = null;
          return;
        }
        tracking = true;
      }

      const damped = Math.min(MAX_PULL, Math.round(dy * 0.45));
      if (damped > currentPull && currentPull < THRESHOLD && damped >= THRESHOLD) {
        haptic("light");
      }
      currentPull = Math.max(0, damped);
      setPull(currentPull);
    };

    const reset = () => {
      startY = null;
      startX = null;
      tracking = false;
      if (currentPull >= THRESHOLD && !refreshing) {
        currentPull = 0;
        setPull(0);
        setRefreshing(true);
        haptic("medium");
        void Promise.all([
          queryClient.invalidateQueries(),
          Promise.resolve(router.refresh()),
        ]).finally(() => {
          window.setTimeout(() => setRefreshing(false), 550);
        });
        return;
      }
      currentPull = 0;
      setPull(0);
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", reset, { passive: true });
    window.addEventListener("touchcancel", reset, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", reset);
      window.removeEventListener("touchcancel", reset);
    };
  }, [queryClient, refreshing, router, standalone]);

  if (pull <= 6 && !refreshing) return null;

  const progress = Math.min(1, pull / THRESHOLD);
  const translate = refreshing ? 56 : Math.min(68, pull * 0.65);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 flex justify-center"
      style={{
        transform: `translateY(${translate}px)`,
        transition: pull > 0 && !refreshing ? "none" : "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      <span
        className={cn(
          "inline-flex items-center gap-2 rounded-full border border-line bg-surface-elevated px-3.5 py-2 text-[12px] font-bold text-navy shadow-raised",
          refreshing && "border-gold/50",
        )}
      >
        <RotateCw
          size={16}
          strokeWidth={2.25}
          aria-hidden
          className={cn("text-gold-600", refreshing && "animate-spin")}
          style={!refreshing ? { transform: `rotate(${Math.round(progress * 270)}deg)` } : undefined}
        />
        <span>
          {refreshing ? "Refreshing…" : progress >= 1 ? "Release to refresh" : "Pull to refresh"}
        </span>
      </span>
    </div>
  );
}
