function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedCsrfOrigin(
  requestOrigin: string,
  siteUrl: string,
  additionalOrigins?: string,
): boolean {
  const normalizedSite = normalizeOrigin(siteUrl);
  if (!normalizedSite) throw new Error("NEXT_PUBLIC_SITE_URL must be an HTTP(S) origin.");

  const allowed = new Set([normalizedSite]);
  for (const value of (additionalOrigins ?? "").split(",")) {
    const origin = value.trim();
    if (!origin) continue;
    const normalized = normalizeOrigin(origin);
    if (!normalized) throw new Error(`ALLOWED_ORIGINS contains an invalid origin: ${origin}`);
    allowed.add(normalized);
  }

  const normalizedRequest = normalizeOrigin(requestOrigin);
  return normalizedRequest !== null && allowed.has(normalizedRequest);
}
