import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import type { AuthedContext } from "@/middleware/routes";
import { FavouriteService } from "./favourite.service";

export const FavouriteController = {
  async ids(ctx: AuthedContext) { return respond.ok(await FavouriteService.ids(ctx.actor.userId)); },
  async listMeals(ctx: AuthedContext) { const r = await FavouriteService.listMeals(ctx.actor.userId, paginationFrom(ctx.query)); return respond.ok(r.items, "Favourite meals", { ...r.meta, enabled: r.enabled }); },
  async listVendors(ctx: AuthedContext) { const r = await FavouriteService.listVendors(ctx.actor.userId, paginationFrom(ctx.query)); return respond.ok(r.items, "Favourite vendors", { ...r.meta, enabled: r.enabled }); },
  async saveMeal(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await FavouriteService.saveMeal(ctx.actor.userId, ctx.id()), "Saved to favourites"); },
  async removeMeal(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await FavouriteService.removeMeal(ctx.actor.userId, ctx.id()), "Removed from favourites"); },
  async saveVendor(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await FavouriteService.saveVendor(ctx.actor.userId, ctx.id()), "Saved to favourites"); },
  async removeVendor(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await FavouriteService.removeVendor(ctx.actor.userId, ctx.id()), "Removed from favourites"); },
};
