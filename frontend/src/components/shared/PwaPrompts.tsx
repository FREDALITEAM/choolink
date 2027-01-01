"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { BellRing, Download, ExternalLink, Share, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { useMe } from "@/features/auth/hooks";
import { useCart } from "@/features/cart/hooks";
import { useLocalPush, usePushConfig, useRefreshPush } from "@/features/notifications/push";
import { errorMessage } from "@/lib/api/errors";
import { haptic, useBrowserEnvironment } from "@/lib/pwa/environment";
import {
  acknowledgeJustInstalled,
  dismissInstall,
  promptInstall,
  useInstallState,
} from "@/lib/pwa/install";
import { PushSetupError, enablePush } from "@/lib/pwa/push";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const PUSH_ONBOARD_SNOOZE = "cl_push_snooze_onboarding";
const PUSH_ONBOARD_EVENT = "cl:push-onboarding-snoozed";

function readPushSnoozed(): boolean {
  try {
    const until = Number(localStorage.getItem(PUSH_ONBOARD_SNOOZE) ?? 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function subscribePushSnooze(notify: () => void) {
  window.addEventListener(PUSH_ONBOARD_EVENT, notify);
  return () => window.removeEventListener(PUSH_ONBOARD_EVENT, notify);
}

const IN_APP_NAME = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
} as const;

const SUPPRESSED_PREFIXES = [
  "/cart",
  "/checkout",
  "/login",
  "/register",
  "/verify",
  "/forgot",
  "/reset",
  "/payment",
  "/payments",
  "/pay",
  "/delivery",
];

/**
 * Coordinates mobile-first PWA prompts cleanly so at most one non-intrusive card appears at a time:
 * 1) In-app browser hint (WhatsApp/Instagram/etc.),
 * 2) Post-install / standalone notification opt-in for signed-in users,
 * 3) Native Android install banner or iOS "Add to Home Screen" guide.
 */
export function PwaPrompts({ area }: { area: "customer" | "vendor" }) {
  const pathname = usePathname();
  const me = useMe();
  const { count: cartCount } = useCart();
  const env = useBrowserEnvironment();
  const install = useInstallState();
  const pushConfig = usePushConfig(Boolean(me.data));
  const localPush = useLocalPush();
  const refreshPush = useRefreshPush();
  const [pushPending, setPushPending] = useState(false);

  const pushSnoozed = useSyncExternalStore(
    subscribePushSnooze,
    readPushSnoozed,
    () => false,
  );

  if (SUPPRESSED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return null;
  }
  // OrderView already shows inline InstallCard & PushPrompt.
  if (/^\/orders\/[^/]+/.test(pathname)) return null;
  // Don't crowd mobile screens when the floating CartBar is active.
  if (area === "customer" && cartCount > 0) return null;

  const canOfferPushOnboarding =
    (install.isStandalone || install.justInstalled) &&
    Boolean(me.data) &&
    !pushSnoozed &&
    localPush.data?.supported === true &&
    localPush.data.permission === "default" &&
    pushConfig.data?.enabled === true &&
    Boolean(pushConfig.data.publicKey);

  const dockClass = cn(
    "pointer-events-none fixed inset-x-0 z-30 px-3 md:inset-x-auto md:right-6 md:bottom-6 md:w-[390px] md:px-0",
    "bottom-[calc(4.35rem+env(safe-area-inset-bottom)+var(--mobile-viewport-bottom-offset,0px))]",
  );

  if (install.inAppBrowser && env.inAppBrowser) {
    const appLabel = IN_APP_NAME[env.inAppBrowser];
    return (
      <aside aria-label="Browser tip" className={dockClass}>
        <div className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-surface-elevated p-3.5 shadow-raised">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-navy text-gold">
            <ExternalLink size={19} strokeWidth={1.9} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] leading-5 font-bold text-navy">
              Open in {env.platform === "ios" ? "Safari" : "Chrome"}
            </p>
            <p className="mt-0.5 text-[12px] leading-[17px] text-ink-muted">
              You opened ChooLink inside {appLabel}. Tap the menu icon and choose{" "}
              <span className="font-semibold text-navy">
                Open in {env.platform === "ios" ? "Safari" : "browser"}
              </span>{" "}
              to install the app and get order notifications.
            </p>
          </div>
          <IconButton label="Dismiss browser tip" size="sm" onClick={dismissInstall}>
            <X size={17} strokeWidth={1.8} />
          </IconButton>
        </div>
      </aside>
    );
  }

  if (canOfferPushOnboarding) {
    async function enable() {
      if (!configReady(pushConfig.data)) return;
      setPushPending(true);
      try {
        await enablePush(pushConfig.data, me.data?.id ?? null);
        haptic("success");
        toast.success("Notifications are on for this device.");
        acknowledgeJustInstalled();
        refreshPush();
      } catch (error) {
        toast.error(error instanceof PushSetupError ? error.message : errorMessage(error));
        refreshPush();
      } finally {
        setPushPending(false);
      }
    }

    function snoozePush() {
      try {
        localStorage.setItem(PUSH_ONBOARD_SNOOZE, String(Date.now() + SNOOZE_MS));
      } catch {
        // Ignore storage restrictions.
      }
      acknowledgeJustInstalled();
      window.dispatchEvent(new Event(PUSH_ONBOARD_EVENT));
    }

    return (
      <aside aria-label="Enable notifications" className={dockClass}>
        <div className="pointer-events-auto flex flex-col gap-3 rounded-2xl border border-gold/40 bg-surface-elevated p-4 shadow-raised animate-sheet-up">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
              <BellRing size={21} strokeWidth={1.85} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-5 font-bold text-navy">
                {area === "vendor"
                  ? "Never miss a new order"
                  : "Allow notifications on this device"}
              </p>
              <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
                {area === "vendor"
                  ? "Get instant alerts for new orders, even when ChooLink is closed."
                  : "Know the moment the kitchen accepts, prepares, or sends out your meal."}
              </p>
            </div>
            <IconButton label="Not now" size="sm" onClick={snoozePush}>
              <X size={17} strokeWidth={1.8} />
            </IconButton>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              fullWidth
              loading={pushPending}
              loadingLabel="Turning on…"
              onClick={() => void enable()}
            >
              Allow notifications
            </Button>
            <Button size="sm" variant="ghost" onClick={snoozePush}>
              Not now
            </Button>
          </div>
        </div>
      </aside>
    );
  }

  if (install.offer === "prompt") {
    return (
      <aside aria-label="Install ChooLink" className={dockClass}>
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-line bg-surface-elevated p-3.5 shadow-raised animate-sheet-up">
          <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-navy shadow-card">
            <Image src="/brand/symbol.svg" alt="" width={36} height={36} unoptimized />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] leading-5 font-bold text-navy">Install ChooLink</p>
            <p className="text-[12px] leading-[17px] text-ink-muted">
              Instant order alerts &amp; full-screen app experience.
            </p>
          </div>
          <Button
            size="sm"
            className="shrink-0"
            onClick={() => {
              haptic("light");
              void promptInstall();
            }}
          >
            <Download size={15} strokeWidth={2} aria-hidden />
            Install
          </Button>
          <IconButton label="Dismiss install prompt" size="sm" onClick={dismissInstall}>
            <X size={17} strokeWidth={1.8} />
          </IconButton>
        </div>
      </aside>
    );
  }

  if (install.offer === "ios") {
    return (
      <aside aria-label="Install ChooLink on iPhone" className={dockClass}>
        <div className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-surface-elevated p-3.5 shadow-raised animate-sheet-up">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-navy text-gold">
            <Share size={19} strokeWidth={1.85} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] leading-5 font-bold text-navy">Install ChooLink app</p>
            <p className="mt-0.5 text-[12px] leading-[17px] text-ink-muted">
              In Safari, tap <span className="font-semibold text-navy">Share</span> then{" "}
              <span className="font-semibold text-navy">Add to Home Screen</span> for full-screen
              app mode &amp; alerts.
            </p>
          </div>
          <IconButton label="Dismiss iOS install hint" size="sm" onClick={dismissInstall}>
            <X size={17} strokeWidth={1.8} />
          </IconButton>
        </div>
      </aside>
    );
  }

  return null;
}

function configReady<T extends { enabled: boolean; publicKey: string | null }>(
  data: T | undefined,
): data is T & { publicKey: string } {
  return Boolean(data?.enabled && data.publicKey);
}
