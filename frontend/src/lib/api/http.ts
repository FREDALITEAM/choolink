import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { isAllowedCsrfOrigin } from "./csrf-origin";

const NO_STORE = { "Cache-Control": "no-store" };

type ErrorSpec = { status: number; code: string; label: string; key: string; message: string };

/** An error in the same shape the backend uses, for failures that happen in the proxy itself. */
export function errorResponse({ status, ...body }: ErrorSpec, headers?: Record<string, string>) {
  return NextResponse.json(
    { success: false, ...body },
    { status, headers: { ...NO_STORE, ...headers } },
  );
}

export const ERR_CSRF: ErrorSpec = {
  status: 403,
  code: "CHL_E0201",
  label: "PERMISSION_DENIED",
  key: "csrf_blocked",
  message: "This request was blocked for your safety. Reload the page and try again.",
};
export const ERR_UNREACHABLE: ErrorSpec = {
  status: 502,
  code: "CHL_E0017",
  label: "SERVICE_UNAVAILABLE",
  key: "service_unavailable",
  message: "ChooLink is temporarily unavailable. Please try again in a moment.",
};
export const ERR_SESSION_EXPIRED: ErrorSpec = {
  status: 401,
  code: "CHL_E0203",
  label: "SESSION_EXPIRED",
  key: "session_expired",
  message: "Your session has expired. Please sign in again.",
};
export const ERR_TOKEN_EXPIRED: ErrorSpec = {
  status: 401,
  code: "CHL_E0203",
  label: "SESSION_EXPIRED",
  key: "token_expired",
  message: "Your session was renewed. Please retry your request.",
};
export const ERR_UNAUTHORIZED: ErrorSpec = {
  status: 401,
  code: "CHL_E0202",
  label: "UNAUTHORIZED",
  key: "unauthorized",
  message: "This request was not authorized.",
};
export const ERR_RATE_LIMITED: ErrorSpec = {
  status: 429,
  code: "CHL_E0019",
  label: "RATE_LIMIT_EXCEEDED",
  key: "rate_limited",
  message: "Too many attempts. Please wait a moment and try again.",
};

/** The 429 to send when the API rate-limited a refresh, passing its Retry-After on. */
export function rateLimitedResponse(retryAfter?: string) {
  return errorResponse(ERR_RATE_LIMITED, retryAfter ? { "Retry-After": retryAfter } : undefined);
}

export const ERR_BAD_PATH: ErrorSpec = {
  status: 404,
  code: "CHL_E0007",
  label: "RESOURCE_NOT_FOUND",
  key: "not_found",
  message: "Not found",
};

export function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF guard for state-changing calls: the request must carry `X-CL-Client: web` (a custom header a cross-site form
 * cannot add) and come from this site. Returns an error response to send, or null when the request may continue.
 */
export function csrfGuard(req: NextRequest): NextResponse | null {
  if (SAFE_METHODS.has(req.method)) return null;
  if (req.headers.get("x-cl-client")?.toLowerCase() !== "web") return errorResponse(ERR_CSRF);

  const origin = req.headers.get("origin");
  if (!origin) {
    return req.headers.get("sec-fetch-site") === "same-origin" ? null : errorResponse(ERR_CSRF);
  }
  if (
    isAllowedCsrfOrigin(
      origin,
      env().NEXT_PUBLIC_SITE_URL,
      process.env.ALLOWED_ORIGINS,
    )
  ) {
    return null;
  }
  return errorResponse(ERR_CSRF);
}
