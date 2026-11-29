"use client";

import { useEffect, useRef } from "react";
import { useTitleBadge } from "@/lib/hooks/useTitleBadge";
import { formatGhs } from "@/lib/format/money";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";
import { useVendorOrders } from "../hooks";
import { playChime, unlockAudio, useSoundEnabled } from "./alerts";

/**
 * Watches the New bucket on every workspace page (one request every 10 seconds, shared with the board). A new order
 * shows a toast and, if the vendor turned it on, a chime. The first answer only sets what is already known.
 */
export function NewOrderAlerts() {
  const { active } = useVendor();
  const live = active.status === "VERIFIED" || active.status === "SUSPENDED";
  const { data } = useVendorOrders(active.id, "new", 1, live);
  const sound = useSoundEnabled();
  const known = useRef<Set<string> | null>(null);
  const orders = data?.data;

  useEffect(() => {
    if (!orders) return;
    const ids = new Set(orders.map((o) => o.id));
    if (known.current) {
      const fresh = orders.filter((o) => !known.current?.has(o.id));
      if (fresh.length === 1) {
        toast.info(
          `New order ${fresh[0].code} · ${formatGhs(fresh[0].totalGhs)}. Accept it before time runs out.`,
        );
      } else if (fresh.length > 1) {
        toast.info(`${fresh.length} new orders are waiting for you.`);
      }
      if (fresh.length > 0 && sound) playChime();
    }
    known.current = ids;
  }, [orders, sound]);

  useEffect(() => {
    if (!sound) return;
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    return () => window.removeEventListener("pointerdown", unlockAudio);
  }, [sound]);

  useTitleBadge(data?.meta?.total ?? orders?.length ?? 0);
  return null;
}
