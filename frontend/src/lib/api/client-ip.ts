import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

/** The API trusts a signed visitor IP only with a secret of at least this length (see api/src/lib/http/request.ts). */
const MIN_SECRET_LENGTH = 32;

export const CLIENT_IP_HEADER = "x-choolink-client-ip";
export const CLIENT_IP_TS_HEADER = "x-choolink-client-ip-ts";
export const CLIENT_IP_SIG_HEADER = "x-choolink-client-ip-sig";

type Source = {
  /** True on Vercel, where `x-vercel-forwarded-for` and `x-real-ip` are written by the platform and cannot be forged. */
  onVercel: boolean;
  /** Outside production the browser's own `x-forwarded-for` is accepted, so the flow can be tested locally. */
  production: boolean;
};

/** A bare IPv4/IPv6 address (an IPv4-mapped IPv6 address is reduced to IPv4), or null. */
export function normalizeIp(raw: string | null | undefined): string | null {
  const value = raw?.split(",")[0]?.trim();
  if (!value || value.length > 64) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
  const ip = mapped ? mapped[1] : value;
  return isIP(ip) ? ip.toLowerCase() : null;
}

/**
 * The visitor's IP from a value the hosting platform sets, never from a header the browser controls. Returns null when no
 * trusted value exists (the API then falls back to its own view of the caller).
 */
export function trustedClientIp(headers: Headers, source: Source): string | null {
  if (source.onVercel) {
    return normalizeIp(headers.get("x-vercel-forwarded-for")) ?? normalizeIp(headers.get("x-real-ip"));
  }
  if (!source.production) return normalizeIp(headers.get("x-forwarded-for"));
  return null;
}

/** `x-choolink-client-ip*` headers: the IP, the time in unix seconds and hex HMAC-SHA256(secret, "<ip>.<ts>"). */
export function signClientIp(ip: string, secret: string, nowMs = Date.now()): Record<string, string> {
  const ts = String(Math.floor(nowMs / 1000));
  return {
    [CLIENT_IP_HEADER]: ip,
    [CLIENT_IP_TS_HEADER]: ts,
    [CLIENT_IP_SIG_HEADER]: createHmac("sha256", secret).update(`${ip}.${ts}`).digest("hex"),
  };
}

let warnedMissingSecret = false;

/** Signed visitor-IP headers for a call to the API, or none when the secret or a trusted IP is missing. */
export function clientIpHeaders(headers: Headers): Record<string, string> {
  const secret = process.env.BFF_CLIENT_IP_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    if (process.env.NODE_ENV === "production" && !warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn("[bff] BFF_CLIENT_IP_SECRET is missing or shorter than 32 characters: the API cannot tell visitors apart for rate limits");
    }
    return {};
  }
  const ip = trustedClientIp(headers, {
    onVercel: Boolean(process.env.VERCEL),
    production: process.env.NODE_ENV === "production",
  });
  return ip ? signClientIp(ip, secret) : {};
}
