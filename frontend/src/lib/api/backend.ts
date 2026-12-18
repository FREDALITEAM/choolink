import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  VENDOR_COOKIE,
  clearSessionCookies,
  setSessionCookies,
} from "@/lib/auth/cookies";
import { clientIpHeaders } from "./client-ip";
import { createRefresher, type RefreshResult } from "./refresh";
import {
  ERR_SESSION_EXPIRED,
  ERR_TOKEN_EXPIRED,
  ERR_UNAUTHORIZED,
  ERR_UNREACHABLE,
  errorResponse,
  rateLimitedResponse,
} from "./http";
import type { ApiEnvelope } from "./types/common";
import type { RefreshedTokensDto } from "./types/auth";

const BUFFER_LIMIT_BYTES = 1024 * 1024;
const FORWARDED_REQUEST_HEADERS = [
  "content-type",
  "accept",
  "x-vendor-id",
  "user-agent",
];
const FORWARDED_RESPONSE_HEADERS = [
  "content-type",
  "content-disposition",
  "retry-after",
  "x-request-id",
];

export function backendUrl(path: string): string {
  return `${env().API_URL}/api/v1/${path}`;
}

async function refreshWithBackend(
  refreshToken: string,
  extraHeaders: Record<string, string>,
): Promise<RefreshResult> {
  let response: Response;
  try {
    response = await fetch(backendUrl("auth/refresh"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...extraHeaders },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, network: true };
  }
  const body = (await response.json().catch(() => null)) as
    ApiEnvelope<RefreshedTokensDto> | { key?: string } | null;
  if (response.ok && body && "data" in body && body.data) return { ok: true, tokens: body.data };
  if (response.status === 429) {
    return { ok: false, network: false, rateLimited: true, retryAfter: response.headers.get("Retry-After") ?? undefined };
  }
  if (response.status === 408 || response.status === 425 || response.status >= 500) {
    return { ok: false, network: true };
  }
  return { ok: false, network: false, key: body && "key" in body ? body.key : undefined };
}

// One refresher per server process, kept on globalThis so every route bundle shares it.
const globalForRefresh = globalThis as typeof globalThis & {
  __chooRefresh?: ReturnType<typeof createRefresher>;
};
/** Refreshes the session; `req` provides the visitor's signed IP so the API rate-limits that visitor, not this server. */
export const refreshSession = (refreshToken: string, req: NextRequest) =>
  (globalForRefresh.__chooRefresh ??= createRefresher(refreshWithBackend))(
    refreshToken,
    clientIpHeaders(req.headers),
  );

/** The response for a refresh that did not succeed: 429 (wait), 502 (unreachable) or 401 with the cookies cleared. */
export function refreshFailure(result: Exclude<RefreshResult, { ok: true }>): Outcome {
  if ("rateLimited" in result) return { response: rateLimitedResponse(result.retryAfter) };
  if (result.network) return { response: errorResponse(ERR_UNREACHABLE) };
  return { response: errorResponse(ERR_SESSION_EXPIRED), clear: true };
}

export function forwardedHeaders(req: NextRequest): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  for (const [name, value] of Object.entries(clientIpHeaders(req.headers))) headers.set(name, value);
  const vendor = req.cookies.get(VENDOR_COOKIE)?.value;
  if (vendor && !headers.has("x-vendor-id")) headers.set("x-vendor-id", vendor);
  headers.set("x-request-id", req.headers.get("x-request-id") ?? crypto.randomUUID());
  return headers;
}

export function relayHeaders(upstream: Response): Headers {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

type Spec = {
  method: string;
  /** Path under `/api/v1`, already encoded, without a query string. */
  path: string;
  search?: string;
};

type Outcome = {
  response: Response;
  /** New tokens to set on the browser's cookies. */
  tokens?: RefreshedTokensDto;
  clear?: boolean;
};

/**
 * Sends a request to the backend as the signed-in user. The access token comes from the httpOnly cookie. When it is
 * missing or the backend says it expired, the session is refreshed once (shared between parallel requests) and the call
 * is retried. A streamed body cannot be replayed, so those calls answer `token_expired` and the client retries them.
 */
export async function callBackend(req: NextRequest, spec: Spec): Promise<Outcome> {
  let accessToken = req.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  let tokens: RefreshedTokensDto | undefined;

  const hasBody = !["GET", "HEAD"].includes(spec.method) && req.body !== null;
  const declaredLength = Number(req.headers.get("content-length") ?? NaN);
  const isMultipart = (req.headers.get("content-type") ?? "")
    .toLowerCase()
    .startsWith("multipart/");
  const replayable = !hasBody || (!isMultipart && declaredLength <= BUFFER_LIMIT_BYTES);
  const buffered = hasBody && replayable ? await req.arrayBuffer() : null;

  if (!accessToken && refreshToken) {
    const result = await refreshSession(refreshToken, req);
    if (!result.ok) return refreshFailure(result);
    tokens = result.tokens;
    accessToken = result.tokens.accessToken;
  }

  const send = (token: string | undefined) => {
    const headers = forwardedHeaders(req);
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (hasBody && !replayable && req.headers.get("content-length")) {
      headers.set("content-length", req.headers.get("content-length") as string);
    }
    const body = buffered ?? (hasBody ? req.body : null);
    return fetch(`${backendUrl(spec.path)}${spec.search ?? ""}`, {
      method: spec.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      ...(body && !buffered ? { duplex: "half" } : {}),
    } as RequestInit);
  };

  let upstream: Response;
  try {
    upstream = await send(accessToken);
  } catch {
    return { response: errorResponse(ERR_UNREACHABLE), tokens };
  }

  if (upstream.status === 401 && !tokens) {
    if (!refreshToken) {
      return { response: errorResponse(ERR_SESSION_EXPIRED), clear: true };
    }
    const result = await refreshSession(refreshToken, req);
    if (!result.ok) return refreshFailure(result);
    tokens = result.tokens;
    if (replayable) {
      try {
        upstream = await send(result.tokens.accessToken);
      } catch {
        return { response: errorResponse(ERR_UNREACHABLE), tokens };
      }
    }
  }

  if (upstream.status === 401 && tokens && !replayable) {
    return { response: errorResponse(ERR_TOKEN_EXPIRED), tokens };
  }
  if (upstream.status === 401 && tokens) {
    return { response: errorResponse(ERR_UNAUTHORIZED), tokens };
  }

  return { response: upstream, tokens };
}

/** Turns a backend response into the response sent to the browser, applying any cookie changes. */
export function toNextResponse({ response, tokens, clear }: Outcome): NextResponse {
  const upstreamServerTime = response instanceof NextResponse ? null : response.headers.get("date");
  const out =
    response instanceof NextResponse
      ? response
      : new NextResponse(response.status === 204 ? null : response.body, {
          status: response.status,
          headers: relayHeaders(response),
        });
  if (upstreamServerTime) out.headers.set("X-CL-Server-Time", upstreamServerTime);
  if (clear) clearSessionCookies(out);
  else if (tokens) setSessionCookies(out, tokens);
  return out;
}
