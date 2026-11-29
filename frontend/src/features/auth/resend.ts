const KEY = "cl:code-cooldown";

/** Remembers when a code may be requested again, so the timer survives the move from "register" to "verify". */
export function rememberCooldown(phone: string, seconds: number): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ phone, until: Date.now() + seconds * 1000 }));
  } catch {
    // Storage can be blocked; the backend still enforces the cooldown and says how long is left.
  }
}

/** Seconds left for this phone, or 0. */
export function readCooldown(phone: string): number {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as {
      phone: string;
      until: number;
    } | null;
    if (!stored || stored.phone !== phone) return 0;
    return Math.max(0, Math.ceil((stored.until - Date.now()) / 1000));
  } catch {
    return 0;
  }
}
