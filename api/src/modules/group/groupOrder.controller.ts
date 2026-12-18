import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qsBool } from "@/lib/validation/validator";
import type { AuthedContext, PublicContext } from "@/middleware/routes";
import type { CreateOrderInput } from "@/modules/order/order.service";
import { readCart, readDelivery } from "@/modules/order/order.controller";
import { GroupOrderService } from "./groupOrder.service";

const codeOf = (ctx: PublicContext) => {
  const c = String(ctx.params.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(c)) throw Errors.notFound("Group order");
  return c;
};

export const GroupOrderController = {
  async create(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const vendorId = v.uuid("vendorId", { required: true });
    const title = v.string("title", { required: true, min: 2, max: 60, format: "label" });
    const fulfilment = v.enumValue("fulfilment", { PICKUP: "PICKUP", DELIVERY: "DELIVERY" }, { required: true });
    const deliveryZoneId = v.uuid("deliveryZoneId", { nullable: true });
    const closesInMinutes = v.int("closesInMinutes", { min: 10, max: 1440 });
    v.done();
    return respond.created(await GroupOrderService.create(ctx.actor, { vendorId, title, fulfilment, deliveryZoneId: deliveryZoneId ?? null, closesInMinutes }, ctx.meta), "Group order started. Share the link so people can join.");
  },
  async listMine(ctx: AuthedContext) { const r = await GroupOrderService.listMine(ctx.actor, { ...paginationFrom(ctx.query), open: qsBool(ctx.query, "open") }); return respond.ok(r.items, "Group orders", r.meta); },
  async preview(ctx: PublicContext) { ctx.limit(RateRules.MARKET_SEARCH, ctx.meta.ip); return respond.ok(await GroupOrderService.preview(codeOf(ctx))); },
  async join(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const code = v.string("code", { required: true, min: 8, max: 8 });
    v.done();
    if (!/^[A-Za-z0-9]{8}$/.test(code)) throw Errors.notFound("Group order");
    return respond.ok(await GroupOrderService.join(ctx.actor, code, ctx.meta), "You joined the group");
  },
  async get(ctx: AuthedContext) { return respond.ok(await GroupOrderService.get(ctx.actor, ctx.id())); },
  async setItems(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const body = await ctx.body();
    const items = Array.isArray(body.items) && body.items.length === 0 ? [] : readCart({ items: body.items, fulfilment: "PICKUP" }).items; // fulfilment belongs to the group; only items are read here
    return respond.ok(await GroupOrderService.setMyItems(ctx.actor, ctx.id(), items, ctx.meta), "Your meals were saved");
  },
  async leave(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await GroupOrderService.leave(ctx.actor, ctx.id()), "You left the group"); },
  async removeMember(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const userId = ctx.params.userId;
    if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw Errors.notFound("Member");
    return respond.ok(await GroupOrderService.removeMember(ctx.actor, ctx.id(), userId), "Removed from the group");
  },
  async place(ctx: AuthedContext) {
    ctx.limit(RateRules.ORDER_CREATE);
    const body = await ctx.body();
    const v = new Validator(body);
    const paymentMode = v.enumValue("paymentMode", { SELF: "SELF", PAY_FOR_ME: "PAY_FOR_ME" }, { required: true });
    const addressId = v.uuid("addressId", { nullable: true });
    const recipientName = v.string("recipientName", { max: 120, nullable: true, format: "personName" });
    const recipientPhone = v.phone("recipientPhone", { nullable: true });
    const note = v.string("note", { max: 500, nullable: true, format: "sentence" });
    const delivery = v.has("delivery") && body.delivery !== null ? readDelivery(v.nested("delivery")) : null;
    let payForMe: CreateOrderInput["payForMe"];
    if (paymentMode === "PAY_FOR_ME" && v.has("payForMe")) {
      const pv = v.nested("payForMe");
      payForMe = { displayName: pv.string("displayName", { max: 60, nullable: true, collapse: true }), message: pv.string("message", { max: 200, nullable: true, format: "sentence" }) };
    }
    v.done();
    const res = await GroupOrderService.place(ctx.actor, ctx.id(), { paymentMode, addressId, delivery, recipientName, recipientPhone, note, payForMe }, ctx.meta);
    return respond.created(res, paymentMode === "SELF" ? "Group order placed. Complete the payment to send it to the store." : "Your Tua Ma Me link is ready. Share it with the person who will pay.");
  },
  async cancel(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.ok(await GroupOrderService.cancel(ctx.actor, ctx.id(), ctx.meta), "Group order cancelled"); },
};
