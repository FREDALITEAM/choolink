"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const minute = () => Math.floor(Date.now() / 60_000) * 60_000;

/** The current time to the minute, or null on the server and during hydration (so markup never depends on the clock). */
export function useNowMinute(): number | null {
  return useSyncExternalStore(noopSubscribe, minute, () => null);
}
