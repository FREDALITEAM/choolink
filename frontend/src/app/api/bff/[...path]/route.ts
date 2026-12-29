import type { NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { callBackend, toNextResponse } from "@/lib/api/backend";
import { ERR_BAD_PATH, csrfGuard, errorResponse } from "@/lib/api/http";
import { COMMUNITY_FEED_TAG } from "@/lib/marketplace/server";

/** Top-level backend areas the browser may reach. Webhooks and cron are not among them. */
const ALLOWED_AREAS = new Set([
  "account",
  "admin",
  "auth",
  "community",
  "config",
  "delivery",
  "favourites",
  "group-orders",
  "marketplace",
  "notifications",
  "orders",
  "pay",
  "payments",
  "policies",
  "payout",
  "push",
  "share",
  "s",
  "support",
  "unsubscribe",
  "vendor",
]);

/** These answer with tokens, so they only go through /api/session/*, which keeps the tokens in cookies. */
const TOKEN_ENDPOINTS = new Set([
  "POST auth/login",
  "POST auth/refresh",
  "POST auth/verify-phone",
  "POST auth/activation",
  "POST auth/logout",
]);

/**
 * Writes that can add, change or remove a public community request. The server-rendered feed is cached, so it is cleared
 * after any of them succeeds: a new post shows on the next visit instead of after the cache runs out.
 */
const COMMUNITY_WRITES: RegExp[] = [
  /^POST orders$/, // placing an order (a community request is created with it)
  /^PATCH orders\/[^/]+\/items$/, // editing an unpaid order
  /^POST orders\/[^/]+\/cancel$/,
  /^POST community\/[^/]+\/(contribute|report)$/,
  /^POST admin\/community\/[^/]+\/moderate$/,
];
const changesCommunity = (method: string, target: string) =>
  COMMUNITY_WRITES.some((rule) => rule.test(`${method} ${target}`));

function resolvePath(segments: string[], method: string): string | null {
  if (segments.length === 0) return null;
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || /[/\\\u0000-\u001f]/.test(segment))
      return null;
  }
  if (!ALLOWED_AREAS.has(segments[0])) return null;
  if (segments[0] === "unsubscribe" && (method !== "POST" || segments.length !== 1)) {
    return null;
  }
  if (
    segments[0] === "s" &&
    (method !== "GET" || segments.length !== 2 || !/^[a-z0-9]{4,12}$/i.test(segments[1]))
  ) {
    return null;
  }
  const path = segments.join("/");
  if (TOKEN_ENDPOINTS.has(`${method} ${path}`)) return null;
  return segments.map(encodeURIComponent).join("/");
}

async function handle(req: NextRequest, ctx: RouteContext<"/api/bff/[...path]">) {
  const blocked = csrfGuard(req);
  if (blocked) return blocked;

  const { path } = await ctx.params;
  const target = resolvePath(path, req.method);
  if (!target) return errorResponse(ERR_BAD_PATH);

  const outcome = await callBackend(req, {
    method: req.method,
    path: target,
    search: req.nextUrl.search,
  });
  if (
    outcome.response.ok &&
    ((req.method === "PATCH" && target === "vendor/availability") ||
      (req.method === "PUT" && target === "vendor/hours"))
  ) {
    revalidateTag("marketplace-public", { expire: 0 });
  }
  if (outcome.response.ok && changesCommunity(req.method, target)) {
    revalidateTag(COMMUNITY_FEED_TAG, { expire: 0 });
  }
  return toNextResponse(outcome);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
