"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useMyVendor, vendorKeys } from "../hooks";
import { useVendor } from "../VendorContext";

export function AlertRuntime() {
  const { active } = useVendor();
  const vendor = useMyVendor(active.id);
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    const refetch = () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.orders(active.id) });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "NEW_ORDER_ALERT") refetch();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    window.addEventListener("focus", refetch);
    window.addEventListener("online", refetch);
    document.addEventListener("visibilitychange", refetch);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      window.removeEventListener("focus", refetch);
      window.removeEventListener("online", refetch);
      document.removeEventListener("visibilitychange", refetch);
    };
  }, [active.id, queryClient]);

  useEffect(() => {
    if (!pathname.startsWith("/vendor") || !vendor.data?.acceptingOrders) {
      void wakeLock.current?.release();
      wakeLock.current = null;
      return;
    }
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        wakeLock.current = await (navigator as Navigator & {
          wakeLock: { request: (type: "screen") => Promise<WakeLockSentinel> };
        }).wakeLock.request("screen");
        wakeLock.current.addEventListener("release", () => {
          wakeLock.current = null;
          if (!stopped) void acquire();
        }, { once: true });
      } catch {
        // Unsupported or denied by the browser; alerts still work without wake lock.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void wakeLock.current?.release();
      wakeLock.current = null;
    };
  }, [pathname, vendor.data?.acceptingOrders]);

  return null;
}
