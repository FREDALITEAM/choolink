import "server-only";
import { cookies, headers as requestHeaders } from "next/headers";
import { env } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/auth/cookies";
import { apiErrorFromBody, networkError } from "./errors";
import type { ApiEnvelope, ApiResult } from "./types/common";

type ServerFetchOptions = {
  /** Send the signed-in user's access token. Authenticated reads are never cached. */
  auth?: boolean;
  /** Seconds to cache a public read; `false` means never revalidate. */
  revalidate?: number | false;
  cache?: RequestCache;
  signal?: AbortSignal;
  /** Pass the visitor's X-Forwarded-For on, so per-person rate limits in the API see the visitor, not this server. */
  forwardClientIp?: boolean;
};

/** GET from the backend in a Server Component. Unwraps `{ success, data, meta }`; throws `ApiError`. */
export async function serverFetch<T>(
  path: string,
  { auth = false, revalidate, cache, signal, forwardClientIp = false }: ServerFetchOptions = {},
): Promise<ApiResult<T>> {
  const headers = new Headers({ Accept: "application/json" });
  if (auth) {
    const token = (await cookies()).get(ACCESS_COOKIE)?.value;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  if (forwardClientIp) {
    const xff = (await requestHeaders()).get("x-forwarded-for");
    if (xff) headers.set("x-forwarded-for", xff);
  }

  const init: RequestInit & { next?: { revalidate?: number | false } } = { headers, signal };
  if (auth || cache === "no-store") init.cache = "no-store";
  else if (revalidate !== undefined) init.next = { revalidate };
  else if (cache) init.cache = cache;

  let response: Response;
  try {
    response = await fetch(`${env().API_URL}/api/v1/${path.replace(/^\/+/, "")}`, init);
  } catch {
    throw networkError(true);
  }

  const body = (await response.json().catch(() => undefined)) as ApiEnvelope<T> | undefined;
  if (!response.ok || body?.success === false) {
    throw apiErrorFromBody(response.status, body, response.headers.get("Retry-After"));
  }
  return { data: body?.data as T, meta: body?.meta, message: body?.message ?? "" };
}
