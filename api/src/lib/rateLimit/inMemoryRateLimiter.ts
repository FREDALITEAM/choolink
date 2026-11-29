/**
 * Fixed-window, in-memory rate limiter.
 *
 * Suitable for a single long-running Node process (Render web service). Counters are per
 * instance: if you run several instances, each enforces the limit independently, so the
 * effective limit is `limit × instances`. Login brute-force is additionally protected by
 * the per-account lockout stored in the database (users.failed_login_count / locked_until),
 * which is shared across instances. Swap this module for a Redis-backed implementation
 * if you scale out horizontally; the function signature is the only contract.
 */
type Bucket = { count: number; resetAt: number };

const MAX_KEYS = 100_000; // memory ceiling: refuse to track unbounded distinct keys

declare global {
  // eslint-disable-next-line no-var
  var __rateLimitStore: Map<string, Bucket> | undefined;
  // eslint-disable-next-line no-var
  var __rateLimitSweeper: ReturnType<typeof setInterval> | undefined;
}

function store(): Map<string, Bucket> {
  if (!globalThis.__rateLimitStore) globalThis.__rateLimitStore = new Map();
  if (!globalThis.__rateLimitSweeper) {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [k, b] of globalThis.__rateLimitStore!) if (b.resetAt <= now) globalThis.__rateLimitStore!.delete(k);
    }, 60_000);
    timer.unref?.(); // never keep the process alive just for cleanup
    globalThis.__rateLimitSweeper = timer;
  }
  return globalThis.__rateLimitStore;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the window resets (0 when allowed and nothing is pending). */
  retryAfterMs: number;
}

let lastSweep = 0;
let lastWarn = 0;
function sweepExpired(s: Map<string, Bucket>, now: number) {
  if (now - lastSweep < 1000) return; // at most once a second, so a flood cannot make every request scan the whole map
  lastSweep = now;
  for (const [k, b] of s) if (b.resetAt <= now) s.delete(k);
}
function warnFull(now: number) {
  if (now - lastWarn < 60_000) return;
  lastWarn = now;
  console.warn("[rate-limit] store is full of live keys; new keys are not tracked until some expire (possible flood)");
}

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const s = store();
  const now = Date.now();
  let bucket = s.get(key);

  if (!bucket || bucket.resetAt <= now) {
    if (!bucket && s.size >= MAX_KEYS) {
      // Memory is full. First drop buckets that have expired. If it is still full (a flood of distinct keys), never evict
      // someone else's live counter, because that would let an attacker reset their own limits by flooding the store.
      // The new key is simply not tracked for now, and the flood is logged once a minute.
      sweepExpired(s, now);
      if (s.size >= MAX_KEYS) {
        warnFull(now);
        return { allowed: true, remaining: limit, retryAfterMs: 0 };
      }
    }
    bucket = { count: 0, resetAt: now + windowMs };
    s.set(key, bucket);
  }

  bucket.count += 1;
  const allowed = bucket.count <= limit;
  return { allowed, remaining: Math.max(0, limit - bucket.count), retryAfterMs: allowed ? 0 : bucket.resetAt - now };
}

/** Forgets a key (e.g. after a successful login clears the failed-attempt counter). */
export function resetRateLimit(key: string): void {
  store().delete(key);
}
