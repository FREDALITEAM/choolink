"use client";

import { useEffect } from "react";
import { recordVisit } from "@/lib/pwa/install";
import { api } from "@/lib/api/client";
import { enablePush, pushPermission, pushSupported, type PushConfigDto } from "@/lib/pwa/push";
import { unlockAudio } from "@/features/vendor/orders/alerts";
import { registerServiceWorker } from "@/lib/pwa/serviceWorker";

/** Registers the service worker (updates apply silently), counts visits for the install card, re-syncs push. */
export function PwaClient() {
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
        .then(({ data }) => (data.enabled && data.publicKey ? enablePush(data) : undefined))
        .catch((error) => console.error("Could not sync this device's push subscription.", error));
    }
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  return null;
}
