"use client";

import { useSyncExternalStore } from "react";

/** Tracks a CSS media query. Server and first client render report `false`. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Below the md breakpoint (768px). */
export function useIsMobile(): boolean {
  return !useMediaQuery("(min-width: 768px)");
}
