import type { RefreshedTokensDto } from "./types/auth";

export type RefreshResult =
  | { ok: true; tokens: RefreshedTokensDto }
  /** `network`: the backend could not be reached, so the session may still be fine. */
  | { ok: false; network: boolean; key?: string }
  /** The API answered 429: the session is fine, the visitor must wait (`retryAfter` in seconds, when sent). */
  | { ok: false; network: false; rateLimited: true; retryAfter?: string };

type Entry = { promise: Promise<RefreshResult>; settledAt?: number };

type Options = {
  /** How long a successful refresh is reused by requests still carrying the old refresh token. */
  reuseMs?: number;
  now?: () => number;
};

/**
 * The API accepts a just-replaced refresh token during its grace period. This per-instance lock avoids unnecessary
 * concurrent refreshes, and a successful result is kept briefly for requests sent before the browser receives cookies.
 */
export function createRefresher(
  refresh: (refreshToken: string, extraHeaders: Record<string, string>) => Promise<RefreshResult>,
  { reuseMs = 30_000, now = Date.now }: Options = {},
) {
  const entries = new Map<string, Entry>();

  /** `extraHeaders` (the signed visitor IP) go with the request that actually reaches the API. */
  return function refreshOnce(
    refreshToken: string,
    extraHeaders: Record<string, string> = {},
  ): Promise<RefreshResult> {
    const at = now();
    for (const [key, entry] of entries) {
      if (entry.settledAt !== undefined && at - entry.settledAt > reuseMs) entries.delete(key);
    }

    const existing = entries.get(refreshToken);
    if (existing) return existing.promise;

    const entry: Entry = {
      promise: refresh(refreshToken, extraHeaders).then(
        (result) => settle(result),
        () => settle({ ok: false, network: true }),
      ),
    };
    entries.set(refreshToken, entry);

    function settle(result: RefreshResult): RefreshResult {
      if (result.ok) entry.settledAt = now();
      else entries.delete(refreshToken);
      return result;
    }

    return entry.promise;
  };
}
