"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { markInstallEngaged, recordVisit } from "@/lib/pwa/install";
import { pushPermission, pushSupported, syncPushSubscription } from "@/lib/pwa/push";
import { unlockAudio } from "@/features/vendor/orders/alerts";
import { registerServiceWorker } from "@/lib/pwa/serviceWorker";
import { dismissOrderPushNotifications } from "@/lib/pwa/dismissOrderPush";
import { useMe } from "@/features/auth/hooks";
import { usePushConfig } from "@/features/notifications/push";
import { notificationKeys } from "@/features/notifications/hooks";
import { orderKeys } from "@/features/orders/hooks";
import { toast } from "@/lib/toast";

function orderIdFromUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    const match = url.pathname.match(/^\/(?:vendor\/)?orders\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

/** Registers the service worker, tracks engagement for install prompt, and syncs push/queries. */
export function PwaClient() {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const me = useMe();
  const userId = me.data?.id ?? null;
  const pushConfig = usePushConfig(Boolean(userId));

  useEffect(() => {
    void registerServiceWorker().catch((error: unknown) =>
      console.error("Could not register ChooLink's service worker.", error),
    );
    recordVisit();

    const engagedTimer = window.setTimeout(() => markInstallEngaged(), 8_000);
    const unlock = () => {
      void unlockAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });

    let hadController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (hadController) {
        toast.info("ChooLink updated to the latest version.");
      }
      hadController = true;
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    }

    return () => {
      window.clearTimeout(engagedTimer);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
  }, []);

  useEffect(() => {
    if (
      pathname.startsWith("/explore") ||
      pathname.startsWith("/meals") ||
      pathname.startsWith("/vendors") ||
      pathname.startsWith("/orders") ||
      pathname.startsWith("/vendor")
    ) {
      markInstallEngaged();
    }
  }, [pathname]);

  useEffect(() => {
    if (!userId || !pushConfig.data || !pushSupported() || pushPermission() !== "granted") return;
    let active = true;
    const sync = () => {
      if (!active || document.visibilityState === "hidden" || !pushConfig.data) return;
      void syncPushSubscription(pushConfig.data, userId).catch((error: unknown) =>
        console.error("Could not sync this device's push subscription.", error),
      );
    };
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [pushConfig.data, userId]);

  useEffect(() => {
    if (!userId || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== "object" || event.data.type !== "push-received")
        return;
      void queryClient.invalidateQueries(
        { queryKey: notificationKeys.lists() },
        { cancelRefetch: false },
      );
      void queryClient.invalidateQueries(
        { queryKey: notificationKeys.unread() },
        { cancelRefetch: false },
      );
      const orderId = orderIdFromUrl(event.data.url);
      if (orderId) {
        const orderDetailIsResolved = queryClient
          .getQueriesData<{ status?: string }>({
            predicate: (query) =>
              query.queryKey[0] === "vendor" &&
              query.queryKey.includes("orders") &&
              query.queryKey.includes("detail") &&
              query.queryKey.includes(orderId),
          })
          .some(([, order]) => order !== undefined && order.status !== "AWAITING_ACCEPTANCE");
        if (
          pathname.replace(/\/$/, "") === `/vendor/orders/${orderId}` ||
          orderDetailIsResolved
        )
          dismissOrderPushNotifications(orderId);
        void queryClient.invalidateQueries(
          { queryKey: orderKeys.detail(orderId) },
          { cancelRefetch: false },
        );
        void queryClient.invalidateQueries(
          { queryKey: [...orderKeys.all, "list"] },
          { cancelRefetch: false },
        );
        void queryClient.invalidateQueries(
          {
            predicate: (query) =>
              query.queryKey[0] === "vendor" &&
              query.queryKey.includes("orders") &&
              query.queryKey.includes(orderId),
          },
          { cancelRefetch: false },
        );
      }
      void queryClient.invalidateQueries(
        {
          predicate: (query) => query.queryKey[0] === "vendor" && query.queryKey.includes("orders"),
        },
        { cancelRefetch: false },
      );
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [pathname, queryClient, userId]);

  return null;
}
