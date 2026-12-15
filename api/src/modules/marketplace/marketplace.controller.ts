import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { qs, qsBool, qsUuid } from "@/lib/validation/validator";
import { ghsToPesewas } from "@/lib/money/money";
import type { OptionalContext, PublicContext } from "@/middleware/routes";
import { MarketplaceService, type MealSearch } from "./marketplace.service";

const SORTS = ["recommended", "popular", "newest", "price_asc", "price_desc"] as const;

function qsMoney(q: URLSearchParams, key: string): number | undefined {
  const v = qs(q, key, 12);
  if (v === undefined) return undefined;
  try { return ghsToPesewas(v); } catch { throw Errors.validation([{ field: key, message: `${key} must be an amount in GHS such as 25 or 25.50` }]); }
}

export const MarketplaceController = {
  async home(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    return respond.ok(await MarketplaceService.home());
  },
  async categories(ctx: PublicContext) { void ctx; return respond.ok(await MarketplaceService.categories()); },
  async meals(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    const sort = qs(ctx.query, "sort", 20);
    if (sort && !SORTS.includes(sort as (typeof SORTS)[number])) throw Errors.validation([{ field: "sort", message: `sort must be one of: ${SORTS.join(", ")}` }]);
    const s: MealSearch = {
      ...paginationFrom(ctx.query), q: qs(ctx.query, "q", 80), categoryId: qsUuid(ctx.query, "categoryId"), vendorId: qsUuid(ctx.query, "vendorId"),
      town: qs(ctx.query, "town", 80), minPesewas: qsMoney(ctx.query, "minPriceGhs"), maxPesewas: qsMoney(ctx.query, "maxPriceGhs"),
      availableOnly: qsBool(ctx.query, "availableOnly"), pickup: qsBool(ctx.query, "pickup"), delivery: qsBool(ctx.query, "delivery"),
      sort: sort as MealSearch["sort"],
      visitor: ctx.meta.ip ?? undefined, seed: (() => { const v = qs(ctx.query, "seed", 40); return v && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : undefined; })(),
    };
    const { items, meta } = await MarketplaceService.searchMeals(s);
    return respond.list(items, meta);
  },
  async meal(ctx: OptionalContext) {
    return respond.ok(await MarketplaceService.meal(ctx.id(), ctx.actor?.userId ?? ctx.meta.ip ?? "unknown"));
  },
  async vendors(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    const { items, meta } = await MarketplaceService.vendors({ ...paginationFrom(ctx.query), search: qs(ctx.query, "q", 80), town: qs(ctx.query, "town", 80), openNow: qsBool(ctx.query, "openNow") });
    return respond.list(items, meta);
  },
  async storefront(ctx: PublicContext) {
    const slug = ctx.params.slug;
    if (!slug || !/^[a-z0-9-]{1,80}$/i.test(slug)) throw Errors.notFound("Vendor");
    return respond.ok(await MarketplaceService.storefront(slug));
  },
};
