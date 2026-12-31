"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { markInstallEngaged, recordVisit } from "@/lib/pwa/install";
import { pushPermission, pushSupported, syncPushSubscription } from "@/lib/pwa/push";
import { unlockAudio } from "@/features/vendor/orders/alerts";
import { registerServiceWorker } from "@/lib/pwa/serviceWorker";
import { dismissOrderPushNotifications } from "@/lib/pwa/dismissOrderPush";
import { useMe } from "@/features/auth/hooks";
import { usePushConfig } from "@/features/notifications/push";
import {
  cachePushedNotification,
  notificationKeys,
  type NotificationDto,
} from "@/features/notifications/hooks";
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pushedNotification(value: unknown): NotificationDto | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string" ||
    typeof value.type !== "string" ||
    typeof value.title !== "string" ||
    typeof value.body !== "string" ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    (value.vendorId !== null && typeof value.vendorId !== "string") ||
    (value.url !== null && typeof value.url !== "string") ||
    (value.data !== null && !isRecord(value.data))
  )
    return null;
  return {
    id: value.id,
    vendorId: value.vendorId,
    type: value.type,
    title: value.title,
    body: value.body,
    url: value.url,
    data: value.data,
    read: false,
    readAt: null,
    createdAt: value.createdAt,
  };
}

/** Registers the service worker, tracks engagement for install prompt, and syncs push/queries. */
export function PwaClient() {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const me = useMe();
  const userId = me.data?.id ?? null;
  const pushConfig = usePushConfig(Boolean(userId));
  const pendingPushes = useRef<Array<{ notification: NotificationDto | null; url: unknown }>>([]);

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
    if (!("serviceWorker" in navigator)) return;
    if (!userId && !me.isPending) pendingPushes.current = [];
    const refreshNotifications = (notifications: NotificationDto[]) => {
      void queryClient.cancelQueries({ queryKey: notificationKeys.all }).then(() => {
        notifications.forEach((notification) => cachePushedNotification(queryClient, notification));
        void queryClient.invalidateQueries({ queryKey: notificationKeys.lists() });
        void queryClient.invalidateQueries({ queryKey: notificationKeys.unread() });
      });
    };
    const onMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== "object" || event.data.type !== "push-received")
        return;
      const notification = pushedNotification(event.data.notification);
      if (!userId) {
        if (me.isPending) pendingPushes.current.push({ notification, url: event.data.url });
        return;
      }
      refreshNotifications(notification ? [notification] : []);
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
    if (userId && pendingPushes.current.length > 0) {
      const pending = pendingPushes.current.splice(0);
      refreshNotifications(
        pending.flatMap(({ notification }) => (notification ? [notification] : [])),
      );
      for (const { url } of pending) {
        const orderId = orderIdFromUrl(url);
        if (!orderId) continue;
        void queryClient.invalidateQueries({ queryKey: orderKeys.detail(orderId) });
        void queryClient.invalidateQueries({ queryKey: [...orderKeys.all, "list"] });
      }
    }
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [me.isPending, pathname, queryClient, userId]);

  return null;
}
