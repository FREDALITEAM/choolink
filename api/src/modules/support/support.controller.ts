import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { ghsToPesewas } from "@/lib/money/money";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs, qsBool } from "@/lib/validation/validator";
import type { AuthedContext, VendorContext } from "@/middleware/routes";
import { CASE_KINDS, SupportService, whatsappLink, type CaseKind } from "./support.service";

const kinds = Object.fromEntries(CASE_KINDS.map((k) => [k, k])) as Record<CaseKind, CaseKind>;

export const SupportController = {
  // customer
  async open(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const kind = v.enumValue("kind", kinds, { required: true })!;
    const description = v.string("description", { required: true, min: 10, max: 1000, format: "sentence" });
    v.done();
    return respond.created(await SupportService.open(ctx.actor, ctx.id(), { kind, description }, ctx.meta), "Your report was sent");
  },
  async listMine(ctx: AuthedContext) { const r = await SupportService.listMine(ctx.actor, { ...paginationFrom(ctx.query), open: qsBool(ctx.query, "open") }); return respond.ok(r.items, "Reports", r.meta); },
  async getMine(ctx: AuthedContext) { return respond.ok(await SupportService.getMine(ctx.actor, ctx.id())); },
  async message(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body()); const body = v.string("body", { required: true, min: 2, max: 1000, format: "sentence" }); v.done();
    return respond.created(await SupportService.customerMessage(ctx.actor, ctx.id(), body), "Message sent");
  },
  async withdraw(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.updated(await SupportService.withdraw(ctx.actor, ctx.id(), ctx.meta), "Report withdrawn"); },
  async whatsapp(ctx: AuthedContext) { return respond.ok({ whatsapp: await whatsappLink(qs(ctx.query, "orderCode", 20)) }); },

  // vendor
  async vendorList(ctx: VendorContext) { const r = await SupportService.listForVendor(ctx.actor.vendor.vendorId, { ...paginationFrom(ctx.query), open: qsBool(ctx.query, "open") }); return respond.ok(r.items, "Reports", r.meta); },
  async vendorGet(ctx: VendorContext) { return respond.ok(await SupportService.getForVendor(ctx.actor.vendor.vendorId, ctx.id())); },
  async vendorReply(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const body = v.string("body", { required: true, min: 2, max: 1000, format: "sentence" });
    const stance = v.enumValue("stance", { ACCEPTS: "ACCEPTS", DISPUTES: "DISPUTES" } as const);
    v.done();
    return respond.created(await SupportService.vendorReply(ctx.actor, ctx.id(), { body, stance }), "Reply sent");
  },

  // administrator
  async adminList(ctx: AuthedContext) {
    const r = await SupportService.adminList({ ...paginationFrom(ctx.query), status: qs(ctx.query, "status", 12), kind: qs(ctx.query, "kind", 20), search: qs(ctx.query, "q", 40) });
    return respond.ok(r.items, "Support cases", r.meta);
  },
  async adminGet(ctx: AuthedContext) { return respond.ok(await SupportService.adminGet(ctx.id())); },
  async adminReply(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const body = v.string("body", { required: true, min: 2, max: 1000, format: "sentence" }); v.done();
    return respond.created(await SupportService.adminReply(ctx.actor, ctx.id(), body), "Reply sent");
  },
  async adminResolve(ctx: AuthedContext) {
    ctx.limit(RateRules.REFUND_ACTION);
    const v = new Validator(await ctx.body());
    const outcome = v.enumValue("outcome", { REFUND_FULL: "REFUND_FULL", REFUND_PARTIAL: "REFUND_PARTIAL", NO_REFUND: "NO_REFUND" } as const, { required: true })!;
    const amount = v.money("amountGhs");
    const fault = v.enumValue("fault", { VENDOR: "VENDOR", PLATFORM: "PLATFORM" } as const);
    const note = v.string("note", { required: true, min: 5, max: 500, format: "sentence" });
    v.done();
    return respond.updated(await SupportService.resolve(ctx.actor, ctx.id(), { outcome, amountPesewas: amount === undefined ? undefined : ghsToPesewas(amount as string), fault, note }, ctx.meta), "Report resolved");
  },
};
