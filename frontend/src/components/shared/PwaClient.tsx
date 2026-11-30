"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { recordVisit } from "@/lib/pwa/install";
import { api } from "@/lib/api/client";
import { enablePush, pushPermission, pushSupported, type PushConfigDto } from "@/lib/pwa/push";
import { unlockAudio } from "@/features/vendor/orders/alerts";
import {
  applyUpdate,
  getServerSwState,
  getSwState,
  registerServiceWorker,
  subscribeSw,
} from "@/lib/pwa/serviceWorker";

/** Pages where an update must never interrupt: the person is placing an order or paying. */
const BUSY = /^\/(checkout|pay|payment|payments)(\/|$)/;

/** Registers the service worker, counts visits for the install card, and offers a waiting update. */
export function PwaClient() {
  const pathname = usePathname();
  const { waiting } = useSyncExternalStore(subscribeSw, getSwState, getServerSwState);

  useEffect(() => {
    registerServiceWorker();
    recordVisit();
    const unlock = () => {
      void unlockAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    if (pushSupported() && pushPermission() === "granted") {
      void api
        .get<PushConfigDto>("push/config")
        .then(({ data }) => data.enabled && data.publicKey ? enablePush(data) : undefined)
        .catch((error) => console.error("Could not sync this device's push subscription.", error));
    }
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  if (!waiting || BUSY.test(pathname)) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 md:bottom-6"
    >
      <div className="flex w-full max-w-sm items-center gap-3 rounded-xl border border-navy bg-navy px-4 py-3 text-white shadow-raised">
        <RefreshCw size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-gold" />
        <p className="flex-1 text-[13px] leading-[18px] font-semibold">
          A new version of ChooLink is ready
        </p>
        <Button size="sm" onClick={applyUpdate}>
          Refresh
        </Button>
      </div>
    </div>
  );
}
