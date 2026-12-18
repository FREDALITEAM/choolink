import { apiErrorFromBody, networkError } from "./errors";
import { signalNetwork } from "./signals";
import type { ApiEnvelope, ApiResult } from "./types/common";
import { STALL_MS, browserOffline, recordResponseTime, recordStall } from "@/lib/hooks/useOnline";
import { ACCESS_EXPIRY_COOKIE } from "@/lib/auth/session-cookies";
import { clearUserData } from "@/lib/auth/user-data";
import { observeServerTime } from "@/lib/time/server-clock";

export const CLIENT_HEADER = "X-CL-Client";
export const BFF_BASE = "/api/bff";
export const SESSION_BASE = "/api/session";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type QueryValue = string | number | boolean | null | undefined;

export type RequestOptions = {
  body?: unknown;
  query?: Record<string, QueryValue>;
  vendorId?: string;
  signal?: AbortSignal;
  /** For public calls where a 401 is an answer (a bad link), not a sign the session ended. */
  noRedirect?: boolean;
};

type InternalOptions = RequestOptions & { redirectOnUnauthorized: boolean };

const SIGNED_OUT_KEYS = new Set(["session_expired"]);

export function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** True while this browser holds a session (the readable access-expiry cookie lives as long as the refresh cookie). */
function hasSessionCookie(): boolean {
  return typeof document !== "undefined" && document.cookie.includes(`${ACCESS_EXPIRY_COOKIE}=`);
}

/**
 * `sessionEnded`: someone was signed in and their session is over, so their data leaves this device. A visitor who
 * reaches a signed-in step (a guest cart at checkout) keeps their cart.
 */
function redirectToLogin(sessionEnded: boolean) {
  if (typeof window === "undefined") return;
  const { pathname, search, origin } = window.location;
  if (sessionEnded) clearUserData();
  if (pathname === "/login") return;
  // A full navigation on purpose: it drops every cached query of the ended session.
  window.location.assign(new URL(`/login?next=${encodeURIComponent(pathname + search)}`, origin));
}

async function request<T>(
  base: string,
  method: Method,
  path: string,
  options: InternalOptions,
  retried = false,
): Promise<ApiResult<T>> {
  const headers = new Headers({ Accept: "application/json", [CLIENT_HEADER]: "web" });
  if (options.vendorId) headers.set("X-Vendor-Id", options.vendorId);

  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  const url = `${base}/${path.replace(/^\/+/, "")}${buildQuery(options.query)}`;
  // Read before the call: the proxy clears the cookies in the same answer that says the session expired.
  const hadSession = hasSessionCookie();

  // How long ChooLink takes to answer feeds the slow-connection notice; a call still waiting after STALL_MS counts at once.
  const startedAt = performance.now();
  const timed = !(body instanceof FormData); // an upload is slow because of its size, not the network
  const stall = timed ? setTimeout(recordStall, STALL_MS) : undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      signal: options.signal,
      cache: "no-store",
    });
    if (base === BFF_BASE) {
      observeServerTime(
        response.headers.get("X-CL-Server-Time"),
        startedAt,
        performance.now(),
      );
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    signalNetwork(false);
    throw networkError(!browserOffline());
  } finally {
    clearTimeout(stall);
  }

  signalNetwork(true);
  if (timed) recordResponseTime(performance.now() - startedAt);
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }

  if (!response.ok || (parsed as ApiEnvelope | undefined)?.success === false) {
    const error = apiErrorFromBody(response.status, parsed, response.headers.get("Retry-After"));
    // The proxy refreshes the cookies before answering with this; a streamed upload could not be replayed there.
    if (response.status === 401 && error.key === "token_expired" && !retried) {
      return request<T>(base, method, path, options, true);
    }
    if (
      response.status === 401 &&
      options.redirectOnUnauthorized &&
      SIGNED_OUT_KEYS.has(error.key)
    ) {
      redirectToLogin(hadSession);
    }
    throw error;
  }

  const envelope = (parsed ?? {}) as ApiEnvelope<T>;
  return { data: envelope.data as T, meta: envelope.meta, message: envelope.message ?? "" };
}

const bff =
  (method: Method) =>
  <T>(path: string, options: RequestOptions = {}) =>
    request<T>(BFF_BASE, method, path, { ...options, redirectOnUnauthorized: !options.noRedirect });

/** Browser client for the ChooLink API, through the BFF proxy. Unwraps `{ success, data, meta }`; throws `ApiError`. */
export const api = {
  get: bff("GET"),
  post: bff("POST"),
  put: bff("PUT"),
  patch: bff("PATCH"),
  delete: bff("DELETE"),
};

/** Calls to `/api/session/*`: they set or clear the cookies and never expose tokens. A 401 here is a normal answer, not a redirect. */
export const sessionApi = {
  get: <T>(path: string, options: RequestOptions = {}) =>
    request<T>(SESSION_BASE, "GET", path, { ...options, redirectOnUnauthorized: false }),
  post: <T>(path: string, options: RequestOptions = {}) =>
    request<T>(SESSION_BASE, "POST", path, { ...options, redirectOnUnauthorized: false }),
};
