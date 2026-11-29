import type { RefreshedTokensDto } from "./types/auth";

export type RefreshResult =
  | { ok: true; tokens: RefreshedTokensDto }
  /** `network`: the backend could not be reached, so the session may still be fine. */
  | { ok: false; network: boolean; key?: string };

type Entry = { promise: Promise<RefreshResult>; settledAt?: number };

type Options = {
  /** How long a successful refresh is reused by requests still carrying the old refresh token. */
  reuseMs?: number;
  now?: () => number;
};

/**
 * Refresh tokens rotate and the backend treats a replayed one as theft, so parallel requests that carry the same
 * refresh token must share a single refresh. A successful result is also kept briefly for requests that were sent
 * before the browser received the new cookies.
 */
export function createRefresher(
  refresh: (refreshToken: string) => Promise<RefreshResult>,
  { reuseMs = 30_000, now = Date.now }: Options = {},
) {
  const entries = new Map<string, Entry>();

  return function refreshOnce(refreshToken: string): Promise<RefreshResult> {
    const at = now();
    for (const [key, entry] of entries) {
      if (entry.settledAt !== undefined && at - entry.settledAt > reuseMs) entries.delete(key);
    }

    const existing = entries.get(refreshToken);
    if (existing) return existing.promise;

    const entry: Entry = {
      promise: refresh(refreshToken).then(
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
