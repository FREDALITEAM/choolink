"use client";

import { useSyncExternalStore } from "react";
import { NETWORK_FAILURE_EVENT, NETWORK_OK_EVENT } from "@/lib/api/signals";

let failed = false;
let lastOnlineAt = Date.now();

/** When the app last heard from the network, for "showing what we had at 14:32". */
export const getLastOnlineAt = () => lastOnlineAt;

function subscribe(notify: () => void) {
  const onFailure = () => {
    failed = true;
    notify();
  };
  const onOk = () => {
    failed = false;
    lastOnlineAt = Date.now();
    notify();
  };
  window.addEventListener("online", onOk);
  window.addEventListener("offline", notify);
  window.addEventListener(NETWORK_FAILURE_EVENT, onFailure);
  window.addEventListener(NETWORK_OK_EVENT, onOk);
  return () => {
    window.removeEventListener("online", onOk);
    window.removeEventListener("offline", notify);
    window.removeEventListener(NETWORK_FAILURE_EVENT, onFailure);
    window.removeEventListener(NETWORK_OK_EVENT, onOk);
  };
}

/**
 * The browser's own "no network" flag. Ignored when the app is served from this machine (local development): the app
 * and the API are still reachable with Wi-Fi off, so only real request failures count there.
 */
export function browserOffline(): boolean {
  if (typeof navigator === "undefined") return false;
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return false;
  return !navigator.onLine;
}

/** False when the browser reports offline, or when a request just failed at the network level. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !browserOffline() && !failed,
    () => true,
  );
}
