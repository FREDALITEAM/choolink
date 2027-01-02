/** Close only this device's already displayed push cards for one vendor order. */
export async function dismissOrderPushNotifications(orderId: string, snapshotAt?: string) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

  const expectedUrl = `/vendor/orders/${encodeURIComponent(orderId)}`;
  const expectedTag = `o${orderId.replace(/-/g, "")}`;

  try {
    const registration = await navigator.serviceWorker.ready;
    if (typeof registration.getNotifications === "function") {
      const notifications = await registration.getNotifications();
      for (const notification of notifications) {
        const data = notification.data;
        const dataUrl = typeof data === "object" && data !== null && typeof (data as Record<string, unknown>).url === "string"
          ? String((data as Record<string, unknown>).url)
          : "";
        const dataOrderId = typeof data === "object" && data !== null
          ? String((data as Record<string, unknown>).orderId ?? "")
          : "";
        const urlMatches = dataUrl.replace(/\/$/, "") === expectedUrl;
        const tagMatches = notification.tag === expectedTag;
        const createdAt = typeof data === "object" && data !== null
          ? String((data as Record<string, unknown>).createdAt ?? "")
          : "";
        const arrivesAfterSnapshot = snapshotAt && createdAt
          ? Date.parse(createdAt) > Date.parse(snapshotAt)
          : false;
        if (!arrivesAfterSnapshot && (urlMatches || tagMatches || dataOrderId === orderId)) {
          notification.close();
        }
      }
    }

    if (typeof registration.active?.postMessage === "function") {
      registration.active.postMessage({ type: "dismiss-order-push", orderId, snapshotAt });
    }
  } catch {
    // Push dismissal is a best-effort enhancement and never affects order handling.
  }
}
