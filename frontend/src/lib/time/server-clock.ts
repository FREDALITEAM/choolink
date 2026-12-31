type ClockRuntime = {
  wallNow: () => number;
  monotonicNow: () => number;
};

type ClockAnchor = {
  serverMs: number;
  monotonicMs: number;
};

const DATE_HEADER_PRECISION_MS = 500;
const MAX_SAMPLE_DURATION_MS = 10_000;

export function createServerClock(
  runtime: ClockRuntime = {
    wallNow: () => Date.now(),
    monotonicNow: () => performance.now(),
  },
) {
  let anchor: ClockAnchor | null = null;

  return {
    observe(serverTime: string | null, requestStartedAt: number, responseReceivedAt: number) {
      if (!serverTime) return false;
      const serverMs = Date.parse(serverTime);
      const duration = responseReceivedAt - requestStartedAt;
      if (
        !Number.isFinite(serverMs) ||
        !Number.isFinite(duration) ||
        duration < 0 ||
        duration > MAX_SAMPLE_DURATION_MS
      ) {
        return false;
      }

      // HTTP Date has one-second precision; midpoint anchoring limits error from transit time and rounding.
      anchor = {
        serverMs: serverMs + DATE_HEADER_PRECISION_MS,
        monotonicMs: requestStartedAt + duration / 2,
      };
      return true;
    },
    now() {
      return anchor
        ? anchor.serverMs + (runtime.monotonicNow() - anchor.monotonicMs)
        : runtime.wallNow();
    },
  };
}

const serverClock = createServerClock();

export function observeServerTime(
  serverTime: string | null,
  requestStartedAt: number,
  responseReceivedAt: number,
) {
  return serverClock.observe(serverTime, requestStartedAt, responseReceivedAt);
}

export function currentServerTimeMs() {
  return serverClock.now();
}

/** Convert a browser wall-clock timestamp to the API clock using the latest server-time sample. */
export function serverTimeFromWallClock(localTimeMs: number) {
  return localTimeMs + serverClock.now() - Date.now();
}
