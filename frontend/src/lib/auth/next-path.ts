/** A post-login destination that stays on this site: a single-slash path, never `//host` or `/\host`. */
export function safeNext(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || raw.length > 500) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  return raw;
}
