import { NextRequest, NextResponse } from "next/server";

/* ------------------------------------------------------------------ */
/* Allowed origins (CORS)                                              */
/* ------------------------------------------------------------------ */

// Development: local frontends only.
const DEV_ORIGINS = ["http://localhost:3000", "http://localhost:3001"];

// Production: comes from the ALLOWED_ORIGINS env var, e.g.
// ALLOWED_ORIGINS=https://app.example.com,https://www.example.com
// No fallback: if it is unset, browsers are blocked (fails closed).
const configured = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const isProd = process.env.NODE_ENV === "production";
// In dev, ALLOWED_ORIGINS (if set) is honoured too, so a tunnel URL can be tested.
const allowedOrigins = new Set(isProd ? configured : [...DEV_ORIGINS, ...configured]);

/* ------------------------------------------------------------------ */
/* Headers                                                             */
/* ------------------------------------------------------------------ */

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  // Authentication uses the Authorization header (no cookies), so credentials are intentionally not allowed.
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  // X-Vendor-Id: picks the vendor workspace for vendor endpoints when the signed-in person belongs to more than one vendor.
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id, X-Vendor-Id");
  headers.set("Access-Control-Expose-Headers", "X-Request-Id, Retry-After, Content-Disposition");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

/** Defence-in-depth headers for a JSON API: nothing here is cacheable, framable or sniffable. */
function securityHeaders(headers: Headers): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cross-Origin-Resource-Policy", "same-site");
  headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (isProd) headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
}

/* ------------------------------------------------------------------ */
/* Proxy (Next.js 16 replacement for middleware)                       */
/* ------------------------------------------------------------------ */

export function proxy(request: NextRequest) {
  const headers = corsHeaders(request.headers.get("origin"));
  securityHeaders(headers);

  // Preflight: answer immediately, no route handler needed.
  if (request.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers });
  }

  const response = NextResponse.next();
  headers.forEach((value, key) => response.headers.set(key, value));
  // API responses carry personal data and must never be stored by shared caches. Handlers may override (attachments set private, no-store).
  if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: "/api/:path*",
};
