/** Close this device's already displayed push cards for one vendor order. */
export function dismissOrderPushNotifications(orderId: string) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

  const message = { type: "dismiss-order-push", orderId };
  const worker = navigator.serviceWorker.controller;
  if (worker) {
    worker.postMessage(message);
    return;
  }

  void navigator.serviceWorker.ready
    .then((registration) => registration.active?.postMessage(message))
    .catch(() => undefined);
}
