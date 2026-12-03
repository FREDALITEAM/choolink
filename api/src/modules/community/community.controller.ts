import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs } from "@/lib/validation/validator";
import type { AuthedContext, OptionalContext, PublicContext } from "@/middleware/routes";
import { CommunityService } from "./community.service";
import { PayForMeService } from "@/modules/pay-for-me/payForMe.service";

/** Payer details a guest may give. All optional; contact details are kept for a thank-you only when `consent` is true. */
function readPayer(v: Validator) {
  const name = v.string("name", { max: 80, nullable: true, format: "personName" }) ?? null;
  const email = v.email("email", { nullable: true }) ?? null;
  const phone = v.phone("phone", { nullable: true }) ?? null;
  return { name, email, phone };
}

export const CommunityController = {
  async feed(ctx: PublicContext) {
    const { items, meta } = await CommunityService.feed(paginationFrom(ctx.query));
    return respond.list(items, meta);
  },
  async detail(ctx: PublicContext) { return respond.ok(await CommunityService.detail(ctx.id())); },
  async contribute(ctx: OptionalContext) {
    ctx.limit(RateRules.GUEST_PAYMENT, ctx.actor?.userId ?? ctx.meta.ip);
    const v = new Validator(await ctx.optionalBody());
    const payer = readPayer(v);
    const anonymous = v.boolean("anonymous") ?? false;
    const consent = v.boolean("contactConsent") ?? false;
    const message = v.string("message", { max: 200, nullable: true, format: "sentence" }) ?? null;
    v.done();
    const p = await CommunityService.contribute(ctx.id(), { displayName: payer.name, anonymous, email: payer.email, phone: payer.phone, consent, message, ip: ctx.meta.ip ?? null }, ctx.actor);
    return respond.created(p, "Thank you! Open authorizationUrl to pay.");
  },
  async report(ctx: AuthedContext) {
    ctx.limit(RateRules.REPORT);
    const v = new Validator(await ctx.body());
    const reason = v.enumValue("reason", { SPAM: "SPAM", FRAUD: "FRAUD", OFFENSIVE: "OFFENSIVE", OTHER: "OTHER" }, { required: true });
    const details = v.string("details", { max: 500, nullable: true, format: "sentence" }) ?? null;
    v.done();
    return respond.ok(await CommunityService.report(ctx.actor, ctx.id(), reason, details), "Thank you. We will look into it.");
  },
  async thankYou(ctx: AuthedContext) {
    ctx.limit(RateRules.THANK_YOU);
    const v = new Validator(await ctx.body());
    const message = v.string("message", { required: true, min: 2, max: 300, format: "sentence" });
    v.done();
    return respond.created(await CommunityService.sendThankYou(ctx.actor, ctx.id(), message), "Thank-you sent");
  },
  async thankYousReceived(ctx: AuthedContext) { return respond.ok(await CommunityService.thankYousReceived(ctx.actor)); },

  /* ───── Pay for Me (public link) ───── */
  async payLinkView(ctx: PublicContext) {
    ctx.limit(RateRules.PAY_LINK_VIEW, ctx.meta.ip);
    try {
      return respond.ok(await PayForMeService.publicView(ctx.params.token ?? ""));
    } catch (err) {
      ctx.limit(RateRules.PAY_LINK_BAD, ctx.meta.ip); // repeated bad tokens from one address are cut off quickly
      throw err;
    }
  },
  async payLinkPay(ctx: OptionalContext) {
    ctx.limit(RateRules.GUEST_PAYMENT, ctx.actor?.userId ?? ctx.meta.ip);
    const v = new Validator(await ctx.optionalBody());
    const payer = readPayer(v);
    v.done();
    return respond.created(await PayForMeService.pay(ctx.params.token ?? "", payer, ctx.actor), "Open authorizationUrl to pay.");
  },

  /* ───── administrator ───── */
  async adminList(ctx: AuthedContext) {
    const status = qs(ctx.query, "status", 12), moderation = qs(ctx.query, "moderation", 20);
    const { items, meta } = await CommunityService.adminList({ ...paginationFrom(ctx.query),
      status: status && ["OPEN", "FUNDED", "EXPIRED", "CANCELLED", "CLOSED"].includes(status) ? status : undefined,
      moderation: moderation && ["VISIBLE", "HIDDEN_BY_REPORTS", "REMOVED"].includes(moderation) ? moderation : undefined });
    return respond.list(items, meta);
  },
  async adminDetail(ctx: AuthedContext) { return respond.ok(await CommunityService.adminDetail(ctx.id())); },
  async adminModerate(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const action = v.enumValue("action", { hide: "hide", restore: "restore", remove: "remove" }, { required: true });
    const note = v.string("note", { required: true, min: 5, max: 500, format: "sentence" });
    v.done();
    if (!action) throw Errors.validation([{ field: "action", message: "action is required" }]);
    return respond.updated(await CommunityService.moderate(ctx.actor, ctx.id(), action, note, ctx.meta));
  },
  async adminReports(ctx: AuthedContext) {
    const { items, meta } = await CommunityService.openReports(paginationFrom(ctx.query));
    return respond.list(items, meta);
  },
};
