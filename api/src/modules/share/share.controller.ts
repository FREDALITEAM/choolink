import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { qsBool } from "@/lib/validation/validator";
import type { PublicContext, VendorContext } from "@/middleware/routes";
import { ShareService } from "./share.service";

export const ShareController = {
  async vendor(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    const slug = ctx.params.slug;
    if (!slug || !/^[a-z0-9-]{1,80}$/i.test(slug)) throw Errors.notFound("Vendor");
    return respond.ok(await ShareService.forVendor(slug));
  },
  async meal(ctx: PublicContext) { ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip); return respond.ok(await ShareService.forMeal(ctx.id())); },
  async resolve(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    return respond.ok(await ShareService.resolve((ctx.params.code ?? "").toLowerCase(), { count: qsBool(ctx.query, "count") === true, visitor: ctx.meta.ip ?? "unknown" }));
  },
  async vendorOverview(ctx: VendorContext) { return respond.ok(await ShareService.vendorOverview(ctx.actor.vendor.vendorId)); },
};
