import { ApiError } from "@/lib/api/errors";

/** After this many failed polls in a row, wait SLOW_MS; after twice as many, MAX_MS. */
const FAILURES_BEFORE_SLOWING = 2;
const SLOW_MS = 30_000;
const MAX_MS = 60_000;
/** A Retry-After longer than this is not followed by polling (the next focus or reconnect still refetches). */
const RETRY_AFTER_CAP_MS = 5 * 60_000;

type PollState<TData = unknown> = {
  dataUpdateCount: number;
  errorUpdateCount: number;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  error: unknown;
  data?: TData;
};

type Seen = { data: number; errors: number; streak: number };
const seen = new WeakMap<object, Seen>();

/** Failed polls since the last success, worked out from the query's own counters (they only ever grow). */
export function failureStreak<TData>(key: object, state: PollState<TData>): number {
  const lastFailed = state.errorUpdatedAt > state.dataUpdatedAt;
  const prev = seen.get(key);
  let streak: number;
  if (!lastFailed) streak = 0;
  else if (!prev || state.dataUpdateCount > prev.data) streak = 1;
  else streak = prev.streak + Math.max(0, state.errorUpdateCount - prev.errors);
  seen.set(key, { data: state.dataUpdateCount, errors: state.errorUpdateCount, streak });
  return streak;
}

/**
 * The wait before the next poll: the normal rhythm while things work, longer after repeated failures, and at least the
 * API's Retry-After (and never under a minute) after a 429.
 */
export function nextPollDelay<TData>(
  baseMs: number,
  state: PollState<TData>,
  streak: number,
): number {
  const lastFailed = state.errorUpdatedAt > state.dataUpdatedAt;
  if (lastFailed && state.error instanceof ApiError && state.error.status === 429) {
    const retryMs = (state.error.retryAfterSeconds ?? 0) * 1000;
    return Math.min(Math.max(MAX_MS, retryMs), RETRY_AFTER_CAP_MS);
  }
  if (streak >= FAILURES_BEFORE_SLOWING * 2) return Math.max(baseMs, MAX_MS);
  if (streak >= FAILURES_BEFORE_SLOWING) return Math.max(baseMs, SLOW_MS);
  return baseMs;
}

/**
 * Query options for a screen that polls (vendor order board, order detail):
 *  - polls every `baseMs` only while the tab is visible (TanStack pauses intervals for hidden tabs);
 *  - refetches at once when the tab comes back, the window gains focus or the connection returns, even if fresh;
 *  - backs off to 30–60 s after repeated failures or a 429;
 *  - never overlaps: TanStack runs one fetch per query at a time and an interval tick joins one in flight.
 */
export function pollingOptions<TData = unknown>(
  baseMs: number,
  shouldPoll?: (query: { state: PollState<TData> }) => boolean,
) {
  return {
    refetchInterval: (query: { state: PollState<TData> }) =>
      shouldPoll && !shouldPoll(query)
        ? false
        : typeof document !== "undefined" && document.visibilityState === "hidden"
          ? false
          : nextPollDelay(baseMs, query.state, failureStreak(query, query.state)),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always" as const,
    refetchOnReconnect: "always" as const,
  };
}
