"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A slim gold bar across the top of the screen while the app moves to another page, so a tap never feels ignored.
 * It starts on a click on any in-app link (or when code calls startNavigationProgress() before router.push) and
 * finishes when the address changes. Fast navigations (under SHOW_AFTER_MS) never show it, so it does not flicker.
 */

type Phase = "idle" | "waiting" | "running" | "finishing";

const SHOW_AFTER_MS = 120;
const FINISH_MS = 350;
/** Gives up quietly if the page never changes (a cancelled or failed navigation). */
const GIVE_UP_MS = 12_000;

let phase: Phase = "idle";
let showTimer: ReturnType<typeof setTimeout> | undefined;
let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
let finishTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setPhase(next: Phase) {
  if (phase === next) return;
  phase = next;
  for (const listener of listeners) listener();
}

/** Call right before router.push / router.replace from a button, so the bar starts on the tap itself. */
export function startNavigationProgress() {
  if (phase === "waiting" || phase === "running") return;
  clearTimeout(finishTimer);
  setPhase("waiting");
  showTimer = setTimeout(() => setPhase("running"), SHOW_AFTER_MS);
  giveUpTimer = setTimeout(finishNavigationProgress, GIVE_UP_MS);
}

function finishNavigationProgress() {
  clearTimeout(showTimer);
  clearTimeout(giveUpTimer);
  if (phase === "running") {
    setPhase("finishing");
    finishTimer = setTimeout(() => setPhase("idle"), FINISH_MS);
  } else if (phase === "waiting") {
    setPhase("idle");
  }
}

function isInAppNavigation(event: MouseEvent): boolean {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return false;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return false;
  // Same page (or only a #section on it): nothing to wait for.
  return url.pathname !== window.location.pathname || url.search !== window.location.search;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function NavigationProgress() {
  const current = useSyncExternalStore(
    subscribe,
    () => phase,
    () => "idle" as Phase,
  );
  const pathname = usePathname();
  const search = useSearchParams().toString();

  // Start on in-app link clicks (capture phase: before Next.js handles the click).
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (isInAppNavigation(event)) startNavigationProgress();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // The address changed: the new page is on its way to the screen.
  useEffect(() => {
    finishNavigationProgress();
  }, [pathname, search]);

  if (current !== "running" && current !== "finishing") return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading the next page"
      aria-busy={current === "running"}
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[70] h-[3px]"
    >
      <div
        className={
          current === "running"
            ? "h-full w-full origin-left animate-nav-progress rounded-r-full bg-gold shadow-[0_0_8px_rgba(221,175,54,0.8)]"
            : "h-full w-full origin-left animate-nav-done rounded-r-full bg-gold"
        }
      />
    </div>
  );
}
