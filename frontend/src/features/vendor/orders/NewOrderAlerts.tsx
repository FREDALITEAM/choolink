"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { Bell, BellOff, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { errorMessage } from "@/lib/api/errors";
import { formatGhs } from "@/lib/format/money";
import { useVendor } from "../VendorContext";
import { useVendorOrders } from "../hooks";
import { useLocalPush, usePushConfig, useRefreshPush } from "@/features/notifications/push";
import { enablePush } from "@/lib/pwa/push";
import { useMe } from "@/features/auth/hooks";
import { currentServerTimeMs } from "@/lib/time/server-clock";
import {
  playChime,
  setOrderAlertsMuted,
  unlockAudio,
  useAudioUnlocked,
  useOrderAlertsMuted,
  useSoundEnabled,
} from "./alerts";
import { isAcceptanceOverdue } from "./actions";

export function NewOrderAlerts() {
  const { active } = useVendor();
  const router = useRouter();
  const pathname = usePathname();
  const live = active.status === "VERIFIED" || active.status === "SUSPENDED";
  const { data, refetch } = useVendorOrders(active.id, "new", 1, live);
  const sound = useSoundEnabled();
  const muted = useOrderAlertsMuted();
  const unlocked = useAudioUnlocked();
  const pushConfig = usePushConfig(live);
  const localPush = useLocalPush();
  const refreshPush = useRefreshPush();
  const me = useMe();
  const userId = me.data?.id ?? null;
  const known = useRef<Set<string> | null>(null);
  const [fixing, setFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [expiredIds, setExpiredIds] = useState<Set<string>>(() => new Set());
  const orders = useMemo(() => data?.data ?? [], [data?.data]);
  const now = currentServerTimeMs();
  const awaiting = orders.filter(
    (order) =>
      order.status === "AWAITING_ACCEPTANCE" &&
      order.acceptBy &&
      !expiredIds.has(order.id) &&
      !isAcceptanceOverdue(order, now),
  );
  const activeOrder = awaiting[0];
  const activeOrderId = activeOrder?.id ?? null;
  const detailOpen = activeOrder ? pathname === `/vendor/orders/${activeOrder.id}` : false;
  useEffect(() => {
    if (orders.length === 0) return;
    const ids = new Set(awaiting.map((order) => order.id));
    if (known.current) {
      const fresh = awaiting.filter((order) => !known.current?.has(order.id));
      if (fresh.length > 0) {
        if ("vibrate" in navigator) navigator.vibrate([180, 90, 180]);
        if (sound && !muted) playChime();
      }
    }
    known.current = ids;
  }, [awaiting, orders.length, sound, muted]);

  useEffect(() => {
    if (!activeOrderId || detailOpen || muted || !sound) return;
    const timer = window.setInterval(() => {
      playChime();
      if ("vibrate" in navigator) navigator.vibrate(120);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [activeOrderId, detailOpen, muted, sound]);

  useEffect(() => {
    if (!activeOrderId || detailOpen) return;
    let visible = true;
    const original = document.title.replace(/^\(\d+\)\s*/, "");
    const interval = window.setInterval(() => {
      document.title = visible ? "(1) New order" : `(1) ${original}`;
      visible = !visible;
    }, 1_000);
    document.title = `(1) New order`;
    return () => {
      window.clearInterval(interval);
      document.title = original;
    };
  }, [activeOrderId, detailOpen]);

  useEffect(() => {
    const badge = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (activeOrderId && !detailOpen)
      void badge.setAppBadge?.(awaiting.length).catch(() => undefined);
    else void badge.clearAppBadge?.().catch(() => undefined);
  }, [activeOrderId, awaiting.length, detailOpen]);

  const fixAlerts = useCallback(async () => {
    setFixing(true);
    setFixError(null);
    try {
      const ok = await unlockAudio();
      if (!ok) {
        setFixError("Tap the page again to allow sound, then try turning on alerts.");
      }
      if (pushConfig.data) await enablePush(pushConfig.data, userId);
      await refetch();
      refreshPush();
    } catch (error) {
      setFixError(errorMessage(error));
    } finally {
      setFixing(false);
    }
  }, [userId, pushConfig.data, refreshPush, refetch]);

  const isPushOn =
    localPush.data?.supported === true &&
    localPush.data.permission === "granted" &&
    localPush.data.subscribed === true &&
    pushConfig.data?.enabled === true &&
    !!pushConfig.data.publicKey;
  const alertsOn = isPushOn && unlocked;

  function toggleMute() {
    const next = !muted;
    if (!setOrderAlertsMuted(next)) {
      setFixError("This browser could not save the mute setting.");
    }
  }

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {activeOrder && !detailOpen ? (
        <Card className="bg-gold-50 flex w-full flex-col gap-3 border-2 border-gold p-4 md:flex-row md:items-center md:justify-between md:p-5">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-[13px] font-bold tracking-wide text-navy uppercase">
              New order waiting
            </p>
            <p className="text-[20px] leading-6 font-bold text-navy">
              {activeOrder.code}{" "}
              <span className="font-semibold">· {formatGhs(activeOrder.totalGhs)}</span>
            </p>
            <p className="text-[14px] text-ink">
              {activeOrder.fulfilment === "DELIVERY" ? "Delivery" : "Pickup"} · Please accept or
              reject this order.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <CountdownPill
              until={activeOrder.acceptBy!}
              purpose="to accept this order"
              onExpire={() => {
                setExpiredIds((current) => new Set(current).add(activeOrder.id));
                void refetch();
              }}
            />
            <Button variant="outline" onClick={toggleMute} aria-pressed={muted}>
              {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
              {muted ? "Unmute" : "Mute"}
            </Button>
            <Button onClick={() => router.push(`/vendor/orders/${activeOrder.id}` as Route)}>
              Open order
            </Button>
          </div>
        </Card>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold ${
            alertsOn ? "bg-success-50 text-success" : "bg-warning-50 text-warning"
          }`}
          role="status"
        >
          {alertsOn ? <Bell size={15} aria-hidden /> : <BellOff size={15} aria-hidden />}
          Alerts: {alertsOn ? "ON" : "OFF"}
        </span>
        {!alertsOn ? (
          <Button size="sm" variant="outline" loading={fixing} onClick={() => void fixAlerts()}>
            Turn on alerts
          </Button>
        ) : null}
        {fixError ? <span className="text-[13px] text-danger">{fixError}</span> : null}
      </div>
    </div>
  );
}
