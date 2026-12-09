"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useMyVendor } from "../hooks";
import { useVendor } from "../VendorContext";

export function AlertRuntime() {
  const { active } = useVendor();
  const vendor = useMyVendor(active.id);
  const pathname = usePathname();
  const wakeLock = useRef<WakeLockSentinel | null>(null);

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
        wakeLock.current = await (
          navigator as Navigator & {
            wakeLock: { request: (type: "screen") => Promise<WakeLockSentinel> };
          }
        ).wakeLock.request("screen");
        wakeLock.current.addEventListener(
          "release",
          () => {
            wakeLock.current = null;
            if (!stopped) void acquire();
          },
          { once: true },
        );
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
