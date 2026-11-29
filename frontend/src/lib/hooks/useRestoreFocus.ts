"use client";

import { useRef } from "react";

/**
 * Overlays opened from state (not from a Radix trigger) have no trigger to return focus to. Spread the result on the
 * Radix content so focus goes back to whatever opened it.
 */
export function useRestoreFocus() {
  const opener = useRef<HTMLElement | null>(null);

  return {
    onOpenAutoFocus: () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus: (event: Event) => {
      if (!opener.current?.isConnected) return;
      event.preventDefault();
      opener.current.focus();
    },
  };
}
