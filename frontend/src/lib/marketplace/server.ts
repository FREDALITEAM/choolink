import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { env } from "@/lib/env";
import type { ApiEnvelope, ApiMeta } from "@/lib/api/types/common";

type Cached<T> = { status: number; data?: T; meta?: ApiMeta };

/** Cache tag of the community feed: cleared by the BFF whenever a request is posted, changed, funded or moderated. */
export const COMMUNITY_FEED_TAG = "community-feed";

/** One cached GET of a public marketplace endpoint, shared by every visitor for 30 seconds. */
async function fetchPublic<T>(path: string): Promise<Cached<T>> {
  "use cache";
  cacheTag("marketplace-public");
  if (path === "community" || path.startsWith("community?") || path.startsWith("community/")) {
    cacheTag(COMMUNITY_FEED_TAG);
  }
  cacheLife({ stale: 30, revalidate: 30, expire: 300 });
  const response = await fetch(`${env().API_URL}/api/v1/${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 404) return { status: 404 };
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  const body = (await response.json()) as ApiEnvelope<T>;
  return { status: 200, data: body.data, meta: body.meta };
}

/**
 * Public, cacheable read for a Server Component. Returns null for a 404 and throws for anything else, so the page can
 * call `notFound()` for the first and let its error boundary handle the second.
 */
export async function publicGet<T>(path: string): Promise<T | null> {
  const result = await fetchPublic<T>(path);
  return result.status === 404 ? null : (result.data as T);
}

/** Same as `publicGet` for a list, keeping the pagination meta. */
export async function publicList<T>(path: string): Promise<{ items: T[]; meta: ApiMeta } | null> {
  const result = await fetchPublic<T[]>(path);
  if (result.status === 404) return null;
  return { items: result.data ?? [], meta: result.meta ?? {} };
}
