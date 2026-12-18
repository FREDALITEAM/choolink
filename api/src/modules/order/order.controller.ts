import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs, qsBool, qsDateTime, qsEnum, qsUuid } from "@/lib/validation/validator";
import { ghsToPesewas } from "@/lib/money/money";
import type { AuthedContext, PublicContext, VendorContext } from "@/middleware/routes";
import { readCoord } from "@/modules/account/account.controller";
import { OrderService, type CreateOrderInput, type DeliveryDetails } from "./order.service";
import type { CartInput } from "./pricing";
import type { OrderStatus } from "./order.shared";
import { buildReorder } from "./reorder";

const STATUSES = {
  AWAITING_PAYMENT: "AWAITING_PAYMENT", AWAITING_ACCEPTANCE: "AWAITING_ACCEPTANCE", ACCEPTED: "ACCEPTED", PREPARING: "PREPARING", READY: "READY",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY", DELIVERY_ATTEMPTED: "DELIVERY_ATTEMPTED", COMPLETED: "COMPLETED", REJECTED: "REJECTED", CANCELLED: "CANCELLED", EXPIRED: "EXPIRED",
} as const;

/** Reads { items, fulfilment, deliveryZoneId }. Quantities are bounded; duplicate meals with the same extras are allowed (two plates). */
export function readCart(body: Record<string, unknown>): CartInput {
  const items = body.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) throw Errors.validation([{ field: "items", message: "items must be a list of 1 to 50 meals" }]);
  const v = new Validator(body);
  const fulfilment = v.enumValue("fulfilment", { PICKUP: "PICKUP", DELIVERY: "DELIVERY" }, { required: true });
  const deliveryZoneId = v.uuid("deliveryZoneId", { nullable: true });
  v.done();
  return {
    fulfilment, deliveryZoneId: deliveryZoneId ?? null,
    items: items.map((it, i) => {
      if (!it || typeof it !== "object") throw Errors.validation([{ field: `items[${i}]`, message: "must be an object" }]);
      const iv = new Validator(it as Record<string, unknown>, `items[${i}].`);
      const mealId = iv.uuid("mealId", { required: true });
      const quantity = iv.int("quantity", { required: true, min: 1, max: 50 });
      iv.done();
      const ex = (it as { extras?: unknown }).extras ?? [];
      if (!Array.isArray(ex) || ex.length > 20) throw Errors.validation([{ field: `items[${i}].extras`, message: "extras must be a list of at most 20" }]);
      const seen = new Set<string>();
      const extras = ex.map((e, j) => {
        if (!e || typeof e !== "object") throw Errors.validation([{ field: `items[${i}].extras[${j}]`, message: "must be an object" }]);
        const ev = new Validator(e as Record<string, unknown>, `items[${i}].extras[${j}].`);
        const extraId = ev.uuid("extraId", { required: true });
        const optionId = ev.uuid("optionId", { nullable: true });
        const q = ev.int("quantity", { min: 1, max: 10 }) ?? 1;
        ev.done();
        // The same extra may be added twice only with different price options (1 small + 1 large); the same price twice is one line with a quantity.
        const key = `${extraId}:${optionId ?? ""}`;
        if (seen.has(key)) throw Errors.validation([{ field: `items[${i}].extras`, message: "Each extra price may appear once per meal (use quantity)" }]);
        seen.add(key);
        return { extraId, optionId: optionId ?? null, quantity: q };
      });
      return { mealId, quantity, extras };
    }),
  };
}

export function readDelivery(v: Validator): DeliveryDetails {
  const town = v.string("town", { max: 80, nullable: true, format: "label" });
  const area = v.string("area", { required: true, max: 100, format: "label" });
  const landmark = v.string("landmark", { max: 150, nullable: true, format: "sentence" });
  const directions = v.string("directions", { max: 500, nullable: true, format: "sentence" });
  const mapUrl = v.string("mapUrl", { max: 500, nullable: true, pattern: /^https:\/\/\S+$/i, patternMessage: "mapUrl must be an https link" });
  const latitude = readCoord(v, "latitude", 4.5, 11.3);
  const longitude = readCoord(v, "longitude", -3.4, 1.3);
  return { town, area, landmark, directions, mapUrl, latitude, longitude };
}

const reasonOf = async (ctx: { body(): Promise<Record<string, unknown>> }, required = true) => {
  const v = new Validator(await ctx.body());
  const reason = v.string("reason", { required, min: 3, max: 300, format: "sentence" });
  v.done();
  return reason;
};

function deliveryToken(ctx: PublicContext): string {
  const token = ctx.params.token;
  if (!token || !/^[A-Za-z0-9_-]{20,60}$/.test(token)) throw Errors.notFound("Delivery");
  return token;
}

export const OrderController = {
  /* ───── customer ───── */
  /** Change the meals, quantities or extras of an unpaid order (e.g. a community request). Body: { items } like when ordering. */
  async updateItems(ctx: AuthedContext) {
    ctx.limit(RateRules.ORDER_CREATE);
    const body = await ctx.body();
    const { items } = readCart({ items: body.items, fulfilment: "PICKUP" }); // fulfilment is the order's own; only items are read here
    return respond.ok(await OrderService.updateItems(ctx.actor, ctx.id(), items, ctx.meta), "Order updated");
  },

  async quote(ctx: AuthedContext) { return respond.ok(await OrderService.quote(readCart(await ctx.body()), ctx.actor)); },

  async create(ctx: AuthedContext) {
    ctx.limit(RateRules.ORDER_CREATE);
    const body = await ctx.body();
    const cart = readCart(body);
    const v = new Validator(body);
    const paymentMode = v.enumValue("paymentMode", { SELF: "SELF", PAY_FOR_ME: "PAY_FOR_ME", COMMUNITY: "COMMUNITY" }, { required: true });
    const addressId = v.uuid("addressId", { nullable: true });
    const delivery = cart.fulfilment === "DELIVERY" && v.has("delivery") && body.delivery !== null ? readDelivery(v.nested("delivery")) : null;
    const recipientName = v.string("recipientName", { max: 120, nullable: true, format: "personName" });
    const recipientPhone = v.phone("recipientPhone", { nullable: true });
    const note = v.string("note", { max: 500, nullable: true, format: "sentence" });
    let payForMe: CreateOrderInput["payForMe"]; let community: CreateOrderInput["community"];
    if (paymentMode === "PAY_FOR_ME" && v.has("payForMe")) {
      const pv = v.nested("payForMe");
      payForMe = { displayName: pv.string("displayName", { max: 60, nullable: true, collapse: true }), message: pv.string("message", { max: 200, nullable: true, format: "sentence" }) };
    }
    if (paymentMode === "COMMUNITY") {
      const cv = v.has("community") ? v.nested("community") : new Validator({});
      community = { displayName: cv.string("displayName", { max: 40, nullable: true, collapse: true }), story: cv.string("story", { max: 300, nullable: true, format: "sentence" }) };
    }
    v.done();
    const res = await OrderService.create(ctx.actor, { ...cart, paymentMode, addressId, delivery, recipientName, recipientPhone, note, payForMe, community }, ctx.meta);
    const msg = paymentMode === "SELF" ? "Order placed. Complete the payment to send it to the vendor."
      : paymentMode === "PAY_FOR_ME" ? "Your Tua Ma Me link is ready. Share it with the person who will pay." : "Your request is live in the community.";
    return respond.created(res, msg);
  },

  async pay(ctx: AuthedContext) {
    ctx.limit(RateRules.PAYMENT_START);
    return respond.created(await OrderService.pay(ctx.actor, ctx.id()), "Payment started. Open authorizationUrl to pay.");
  },
  async list(ctx: AuthedContext) {
    const { items, meta } = await OrderService.listForCustomer(ctx.actor, { ...paginationFrom(ctx.query), active: qsBool(ctx.query, "active") });
    return respond.list(items, meta);
  },
  /** "Order again": a fresh cart from a past order (current menu and prices; nothing is created). */
  async reorder(ctx: AuthedContext) { ctx.limit(RateRules.AUTHED_DEFAULT, ctx.actor.userId); return respond.ok(await buildReorder(ctx.actor, ctx.id())); },
  async get(ctx: AuthedContext) { return respond.ok(await OrderService.getForCustomer(ctx.actor, ctx.id())); },
  /** Delivery orders: the buyer confirms the food arrived. */
  async received(ctx: AuthedContext) { return respond.updated(await OrderService.confirmReceived(ctx.actor, ctx.id(), ctx.meta), "Thanks for confirming. Enjoy your chop!"); },
  async updateDelivery(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const d = readDelivery(v);
    const recipientPhone = v.phone("recipientPhone", { nullable: true });
    const recipientName = v.string("recipientName", { max: 120, nullable: true, format: "personName" });
    v.done();
    return respond.updated(await OrderService.updateDelivery(ctx.actor, ctx.id(), { ...d, recipientPhone, recipientName }));
  },
  async cancel(ctx: AuthedContext) {
    const reason = (await reasonOf(ctx, false)) ?? "Changed my mind";
    const res = await OrderService.cancelByCustomer(ctx.actor, ctx.id(), reason, ctx.meta);
    return respond.ok(res, res.requested ? "Your request to cancel was sent to the vendor." : "Order cancelled");
  },

  /* ───── vendor ───── */
  async vendorList(ctx: VendorContext) {
    const bucket = qs(ctx.query, "bucket", 10);
    if (bucket && !["active", "history", "new"].includes(bucket)) throw Errors.validation([{ field: "bucket", message: "bucket must be new, active or history" }]);
    const date = qs(ctx.query, "date", 10);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Errors.validation([{ field: "date", message: "date must be YYYY-MM-DD" }]);
    const { items, meta } = await OrderService.listForVendor(ctx.actor, {
      ...paginationFrom(ctx.query), status: qsEnum(ctx.query, "status", STATUSES) as OrderStatus | undefined, bucket: bucket as "active" | "history" | "new" | undefined,
      from: qsDateTime(ctx.query, "from"), to: qsDateTime(ctx.query, "to"), search: qs(ctx.query, "q", 60), date,
    });
    return respond.list(items, meta);
  },
  async vendorGet(ctx: VendorContext) { return respond.ok(await OrderService.getForVendor(ctx.actor, ctx.id())); },
  async accept(ctx: VendorContext) { return respond.updated(await OrderService.accept(ctx.actor, ctx.id(), ctx.meta), "Order accepted"); },
  async reject(ctx: VendorContext) { return respond.updated(await OrderService.reject(ctx.actor, ctx.id(), (await reasonOf(ctx))!, ctx.meta), "Order rejected. The customer is being refunded."); },
  async vendorCancel(ctx: VendorContext) { return respond.updated(await OrderService.cancelByVendor(ctx.actor, ctx.id(), (await reasonOf(ctx))!, ctx.meta), "Order cancelled. The customer is being refunded."); },
  async decideCancellation(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const approve = v.boolean("approve", { required: true });
    const note = v.string("note", { max: 300, nullable: true, format: "sentence" }) ?? null;
    v.done();
    return respond.updated(await OrderService.decideCancellation(ctx.actor, ctx.id(), approve, note, ctx.meta));
  },
  async preparing(ctx: VendorContext) { return respond.updated(await OrderService.markPreparing(ctx.actor, ctx.id())); },
  async ready(ctx: VendorContext) { return respond.updated(await OrderService.markReady(ctx.actor, ctx.id())); },
  async dispatch(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const name = v.string("deliveryGuyName", { required: true, min: 2, max: 80, format: "personName" });
    const phone = v.phone("deliveryGuyPhone", { required: true });
    v.done();
    return respond.updated(await OrderService.dispatch(ctx.actor, ctx.id(), { name, phone }), "Order is out for delivery. The buyer and the delivery guy have each other's numbers by SMS.");
  },

  async attemptFailed(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const note = v.string("note", { required: true, min: 3, max: 300, format: "sentence" });
    v.done();
    return respond.updated(await OrderService.attemptFailed(ctx.actor, ctx.id(), note));
  },
  async redispatch(ctx: VendorContext) { return respond.updated(await OrderService.redispatch(ctx.actor, ctx.id())); },
  /** Pickup orders: the customer's 2-digit collection code. */
  async complete(ctx: VendorContext) {
    ctx.limit(RateRules.HANDOVER_VERIFY);
    const v = new Validator(await ctx.body());
    const code = v.string("code", { required: true, max: 2 });
    const orderNumber = v.string("orderNumber", { max: 4 });
    if (orderNumber && !/^\d{1,4}$/.test(orderNumber)) throw Errors.validation([{ field: "orderNumber", message: "orderNumber must be the daily number, for example 06" }]);
    v.done();
    return respond.updated(await OrderService.completeWithCode(ctx.actor, ctx.id(), code, ctx.meta, orderNumber), "Collected. Order complete.");
  },
  /** Delivery orders: the vendor marks it delivered (e.g. the delivery guy phoned in). */
  async delivered(ctx: VendorContext) {
    return respond.updated(await OrderService.markDelivered(ctx.actor, ctx.id(), ctx.meta), "Marked as delivered. Order complete.");
  },


  /* ───── delivery guy link (public, from his SMS) ───── */
  async deliveryView(ctx: PublicContext) {
    ctx.limit(RateRules.DELIVERY_LINK, ctx.meta.ip);
    return respond.ok(await OrderService.deliveryView(deliveryToken(ctx)));
  },
  async deliveryDone(ctx: PublicContext) {
    ctx.limit(RateRules.DELIVERY_LINK, ctx.meta.ip);
    return respond.ok(await OrderService.completeByDeliveryGuy(deliveryToken(ctx), ctx.meta), "Delivered. Thank you!");
  },

  /* ───── administrator ───── */
  async adminList(ctx: AuthedContext) {
    const mode = qs(ctx.query, "paymentMode", 12);
    const { items, meta } = await OrderService.listForAdmin({
      ...paginationFrom(ctx.query), status: qsEnum(ctx.query, "status", STATUSES), vendorId: qsUuid(ctx.query, "vendorId"), customerId: qsUuid(ctx.query, "customerId"),
      search: qs(ctx.query, "search", 60), from: qsDateTime(ctx.query, "from"), to: qsDateTime(ctx.query, "to"), mode: mode && ["SELF", "PAY_FOR_ME", "COMMUNITY"].includes(mode) ? mode : undefined,
    });
    return respond.list(items, meta);
  },
  async adminGet(ctx: AuthedContext) { return respond.ok(await OrderService.getForAdmin(ctx.id())); },
  async adminCancel(ctx: AuthedContext) {
    ctx.limit(RateRules.REFUND_ACTION);
    const v = new Validator(await ctx.body());
    const reason = v.string("reason", { required: true, min: 3, max: 300, format: "sentence" });
    const amount = v.money("refundAmountGhs");
    v.done();
    return respond.updated(await OrderService.cancelByAdmin(ctx.actor, ctx.id(), reason, amount === undefined ? undefined : ghsToPesewas(amount as string), ctx.meta), "Order cancelled");
  },
  async adminComplete(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const note = v.string("note", { required: true, min: 10, max: 300, format: "sentence" });
    v.done();
    return respond.updated(await OrderService.completeByAdmin(ctx.actor, ctx.id(), note, ctx.meta), "Order marked complete");
  },
  async adminResetHandover(ctx: AuthedContext) { return respond.updated(await OrderService.resetHandoverAttempts(ctx.actor, ctx.id(), ctx.meta), "Handover unlocked"); },
};

