import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs, qsBool, qsUuid } from "@/lib/validation/validator";
import type { AuthedContext, PublicContext, VendorContext } from "@/middleware/routes";
import { ReviewService } from "./review.service";

export const ReviewController = {
  /** Customer: PUT /orders/{id}/review { rating 1-5, comment? } creates the review, or changes it while that is allowed. */
  async save(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const rating = v.int("rating", { required: true, min: 1, max: 5 });
    const comment = v.string("comment", { max: 600, nullable: true, format: "sentence" }) ?? null;
    v.done();
    return respond.updated(await ReviewService.save(ctx.actor, ctx.id(), { rating: rating!, comment: comment && comment.trim() ? comment.trim() : null }, ctx.meta), "Thanks for your review");
  },
  /** Public: a store's reviews and rating summary. */
  async publicForVendor(ctx: PublicContext) {
    ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip);
    const slug = ctx.params.slug;
    if (!slug || !/^[a-z0-9-]{1,80}$/i.test(slug)) throw Errors.notFound("Vendor");
    const r = await ReviewService.publicForVendor(slug, paginationFrom(ctx.query));
    return respond.ok(r.items, "Reviews", { ...r.meta, summary: r.summary });
  },
  async vendorList(ctx: VendorContext) {
    const r = await ReviewService.forVendor(ctx.actor.vendor.vendorId, paginationFrom(ctx.query), { unanswered: qsBool(ctx.query, "unanswered") });
    return respond.ok(r.items, "Reviews", { ...r.meta, summary: r.summary });
  },
  async vendorReply(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const reply = v.string("reply", { required: true, min: 2, max: 600, format: "sentence" });
    v.done();
    return respond.updated(await ReviewService.reply(ctx.actor, ctx.actor.vendor.vendorId, ctx.id(), reply!.trim(), ctx.meta), "Reply posted");
  },
  async adminList(ctx: AuthedContext) {
    const st = qs(ctx.query, "status", 10);
    const max = Number(qs(ctx.query, "maxRating", 2) ?? "");
    const r = await ReviewService.adminList({ ...paginationFrom(ctx.query), status: st === "VISIBLE" || st === "HIDDEN" ? st : undefined, vendorId: qsUuid(ctx.query, "vendorId"),
      maxRating: Number.isInteger(max) && max >= 1 && max <= 5 ? max : undefined, search: qs(ctx.query, "search", 80) });
    return respond.list(r.items, r.meta);
  },
  async adminHide(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const reason = v.string("reason", { required: true, min: 3, max: 300, format: "sentence" });
    v.done();
    return respond.updated(await ReviewService.setHidden(ctx.actor, ctx.id(), true, reason!, ctx.meta), "Review hidden");
  },
  async adminUnhide(ctx: AuthedContext) { return respond.updated(await ReviewService.setHidden(ctx.actor, ctx.id(), false, null, ctx.meta), "Review is visible again"); },
};
