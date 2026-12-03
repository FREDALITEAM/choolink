"use client";

import { useSyncExternalStore } from "react";
import { NETWORK_FAILURE_EVENT, NETWORK_OK_EVENT } from "@/lib/api/signals";

/**
 * Connection monitor. Three sources decide what the person is told:
 *  - offline: the browser's own flag, a request that failed at the network level, and a real reachability check
 *    (GET /api/ping) — the browser flag alone says "online" behind captive portals and on data bundles that ran out;
 *  - slow: the browser's network hint (Chrome/Android: 2G, very high round-trip time) and how long ChooLink's own API
 *    calls actually take, including one still hanging after STALL_MS;
 *  - recovered: a short "back online" moment after being offline.
 */

export type ConnectionState = {
  online: boolean;
  slow: boolean;
  /** When the connection came back (for a brief "Back online"), or null. */
  recoveredAt: number | null;
  /** True while a reachability check is running. */
  checking: boolean;
};

/* ---------------------------------------------------------------- slow-connection rule (pure, unit-tested) */

/** A response slower than this counts as slow; faster than FAST_MS counts as fast. */
export const SLOW_MS = 2_500;
export const FAST_MS = 1_200;
/** A request still waiting after this long makes the connection count as slow at once. */
export const STALL_MS = 8_000;
const SAMPLE_SIZE = 5;

export type NetworkHint = { effectiveType?: string; rtt?: number };

/** The browser's own verdict, where it gives one (Chrome and Android: most phones in Ghana). */
export function hintIsSlow(hint: NetworkHint | undefined): boolean {
  if (!hint) return false;
  if (hint.effectiveType === "slow-2g" || hint.effectiveType === "2g") return true;
  return typeof hint.rtt === "number" && hint.rtt >= 1_500;
}

/**
 * Whether the connection is slow, from recent response times (newest last). Hysteresis keeps it from flickering: it
 * turns slow when 3 of the last 5 responses were slow, and back to normal only after 3 fast ones in a row.
 */
export function assessSlow(
  wasSlow: boolean,
  samples: readonly number[],
  hint?: NetworkHint,
): boolean {
  if (hintIsSlow(hint)) return true;
  const recent = samples.slice(-SAMPLE_SIZE);
  if (!wasSlow) return recent.length >= 3 && recent.filter((ms) => ms > SLOW_MS).length >= 3;
  const last3 = samples.slice(-3);
  return !(last3.length === 3 && last3.every((ms) => ms < FAST_MS));
}

/* ---------------------------------------------------------------- the store */

const PROBE_URL = "/api/ping";
const PROBE_TIMEOUT_MS = 5_000;
const PROBE_DELAYS_MS = [3_000, 5_000, 10_000, 20_000, 30_000];

let failed = false;
let slow = false;
let recoveredAt: number | null = null;
let checking = false;
let lastOnlineAt = Date.now();
let samples: number[] = [];
let probeTimer: ReturnType<typeof setTimeout> | null = null;
let probeAttempt = 0;
let started = false;
const listeners = new Set<() => void>();
let snapshot: ConnectionState = { online: true, slow: false, recoveredAt: null, checking: false };
const SERVER_SNAPSHOT: ConnectionState = snapshot;

const isLocalHost = () => {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
};

/**
 * The browser's own "no network" flag. Ignored when the app is served from this machine (local development): the app
 * and the API are still reachable with Wi-Fi off, so only real request failures count there.
 */
export function browserOffline(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isLocalHost()) return false;
  return !navigator.onLine;
}

/** When the app last heard from the network, for "showing what we had at 14:32". */
export const getLastOnlineAt = () => lastOnlineAt;

function networkHint(): NetworkHint | undefined {
  const connection = (navigator as Navigator & { connection?: NetworkHint }).connection;
  return connection ? { effectiveType: connection.effectiveType, rtt: connection.rtt } : undefined;
}

function publish() {
  const online = !browserOffline() && !failed;
  const next: ConnectionState = { online, slow: online && slow, recoveredAt, checking };
  if (
    next.online === snapshot.online &&
    next.slow === snapshot.slow &&
    next.recoveredAt === snapshot.recoveredAt &&
    next.checking === snapshot.checking
  ) {
    return;
  }
  snapshot = next;
  for (const listener of listeners) listener();
}

function markOnline() {
  const wasOffline = !snapshot.online;
  failed = false;
  lastOnlineAt = Date.now();
  probeAttempt = 0;
  if (probeTimer) clearTimeout(probeTimer);
  probeTimer = null;
  if (wasOffline) recoveredAt = Date.now();
  publish();
}

function markOffline() {
  if (!failed) {
    failed = true;
    recoveredAt = null;
    samples = [];
  }
  publish();
  scheduleProbe();
}

function scheduleProbe() {
  if (probeTimer || typeof window === "undefined") return;
  const delay = PROBE_DELAYS_MS[Math.min(probeAttempt, PROBE_DELAYS_MS.length - 1)];
  probeTimer = setTimeout(() => {
    probeTimer = null;
    void checkNow();
  }, delay);
}

/** Asks ChooLink itself whether it can be reached. Used while offline (with back-off) and by "Try again". */
export async function checkNow(): Promise<boolean> {
  if (typeof window === "undefined" || checking) return snapshot.online;
  checking = true;
  publish();
  let reachable = false;
  try {
    const response = await fetch(`${PROBE_URL}?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    reachable = response.ok;
  } catch {
    reachable = false;
  }
  checking = false;
  probeAttempt += 1;
  if (reachable) markOnline();
  else {
    failed = true;
    publish();
    scheduleProbe();
  }
  return reachable;
}

/** Called by the API client for every answered request (any status: the network carried it). */
export function recordResponseTime(ms: number) {
  samples = [...samples, ms].slice(-10);
  slow = assessSlow(slow, samples, networkHint());
  publish();
}

/** Called when a request is still waiting after STALL_MS: the person is staring at a spinner. */
export function recordStall() {
  slow = true;
  publish();
}

/** Clears the "back online" moment once it has been shown. */
export function acknowledgeRecovery() {
  recoveredAt = null;
  publish();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => void checkNow());
  window.addEventListener("offline", () => markOffline());
  window.addEventListener(NETWORK_FAILURE_EVENT, () => markOffline());
  window.addEventListener(NETWORK_OK_EVENT, () => {
    if (failed) markOnline();
  });
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
  connection?.addEventListener?.("change", () => {
    slow = assessSlow(slow, samples, networkHint());
    publish();
  });
  slow = hintIsSlow(networkHint());
  if (browserOffline()) markOffline();
  else publish();
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The full connection state for banners and notices. */
export function useConnection(): ConnectionState {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => SERVER_SNAPSHOT,
  );
}

/** False when the browser reports offline, a request just failed at the network level, or ChooLink can't be reached. */
export function useOnline(): boolean {
  return useConnection().online;
}
