import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor, RequestMeta, VendorActor } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { formatGhs, rowsOf, pesewasToGhs } from "@/lib/money/money";
import { randomToken, safeEqualHex, sha256Hex } from "@/lib/security/crypto";
import { dispatchAfterCommit, notify, topicFor, vendorMemberIds } from "@/lib/notifications/notify";
import { reportEligibility, whatsappLink } from "@/modules/support/support.service";
import { releaseReservations, reserveStock } from "@/modules/menu/stock";
import { ReviewService } from "@/modules/review/review.service";
import { NotificationType, type NotificationTypeName } from "@/lib/notifications/types";
import { queueSms } from "@/lib/notifications/smsOutbox";
import { generateHandoverCode, generateOrderCode } from "@/utils/helpers/codes";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { PaymentService } from "@/modules/payment/payment.service";
import { RefundService, type CreatedRefund } from "@/modules/payment/refund.service";
import { workingDaysLabel } from "@/lib/time/workingDays";
import { PayForMeService } from "@/modules/pay-for-me/payForMe.service";
import { CommunityService } from "@/modules/community/community.service";
import { computeServiceFee } from "@/modules/payment/serviceFee";
import { lockGroupForPlacement } from "@/modules/group/groupOrder.shared";
import { markGroupPlaced } from "@/modules/group/groupOrder.placed";
import { assignDailyNumber, formatDailyNumber, orderRef, readyPickupSms, ymd } from "./dailyNumber";
import { addOwnStoreProblem, assertOrderable, priceCart, quoteDto, type CartInput, type PricedCart } from "./pricing";
import { ACTIVE_PAID_STATUSES, FINAL_STATUSES, addEvent, label, loadOrder, orderDetail, orderList, transition, type OrderRow, type OrderStatus } from "./order.shared";

export interface DeliveryDetails { town?: string | null; area: string; landmark?: string | null; directions?: string | null; mapUrl?: string | null; latitude?: number | null; longitude?: number | null }
export interface CreateOrderInput extends CartInput {
  addressId?: string | null;
  delivery?: DeliveryDetails | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  note?: string | null;
  paymentMode: "SELF" | "PAY_FOR_ME" | "COMMUNITY";
  payForMe?: { displayName?: string | null; message?: string | null };
  community?: { displayName?: string | null; story?: string | null };
}

const DELIVERY_LINK_HOURS = 6;

async function insertOrder(m: EntityManager, cols: Record<string, unknown>): Promise<string> {
  const keys = Object.keys(cols);
  for (let i = 0; i < 5; i++) {
    const r = rowsOf<{ id: string }>(await m.query(
      `INSERT INTO orders (code, ${keys.join(", ")}) VALUES ($1, ${keys.map((_, j) => `$${j + 2}`).join(", ")}) ON CONFLICT (code) DO NOTHING RETURNING id`,
      [generateOrderCode(), ...Object.values(cols)]));
    if (r.length) return r[0].id;
  }
  throw Errors.unavailable("Could not create an order number. Please try again.");
}

/** Customer-facing notification for a status change (one place, so wording stays consistent). */
/** One extra sentence on the completion message while reviews are on (the order page then offers the rating). */
async function reviewHint(m: EntityManager) { return (await PlatformSettingService.value("reviews.enabled", m)) === true ? " How was it? You can rate it in the app." : ""; }

async function tellCustomer(m: EntityManager, o: OrderRow, type: NotificationTypeName, title: string, body: string, opts: { sms?: string; urgency?: "normal" | "high" } = {}) {
  await notify(m, { type, userIds: [o.customer_user_id], title, body, url: `/orders/${o.id}`, dedupeKey: `${type}:${o.id}:${o.row_version}`,
    push: { urgency: opts.urgency ?? "normal", topic: topicFor("o", o.id) }, sms: opts.sms ? { to: [o.recipient_phone], orderId: o.id, body: opts.sms } : undefined });
}

/**
 * Records the refund of a paid order inside the transaction (administrators are alerted, the payer is told when to expect the money).
 * customerToldHere: the caller's own message to the customer carries the refund promise (see refundLine), so a customer who paid for
 * their own order is not told twice in the app. After commit, call sendRefund() with the result.
 */
async function refundIfPaid(m: EntityManager, o: OrderRow, reason: string, by: "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM", userId: string | null,
  amount?: number, opts: { customerToldHere?: boolean } = {}): Promise<CreatedRefund | null> {
  if (o.payment_status !== "PAID" && o.payment_status !== "PARTIALLY_REFUNDED") return null;
  return RefundService.create(m, { order: o, reason, initiatedBy: by, userId, amount, skipPayerNotice: opts.customerToldHere !== false && o.payment_mode === "SELF" });
}
/** The refund promise added to the customer's message: their own money (SELF) or the money of whoever paid for them. */
const refundLine = (r: CreatedRefund | null, o: OrderRow) => (r ? RefundService.promise(r, o.payment_mode === "SELF" ? "yours" : "payer") : "");
const refundSms = (r: CreatedRefund | null, o: OrderRow) => (r
  ? o.payment_mode === "SELF" ? ` Your ${formatGhs(r.amount_pesewas)} will be refunded within ${workingDaysLabel(r.workingDays)}.` : ` Whoever paid will be refunded within ${workingDaysLabel(r.workingDays)}.`
  : "");
/** After commit: e-mails to the platform team and payer, and the Paystack call when approval is switched off. */
const sendRefund = (id: string | null | undefined) => { if (id) void RefundService.afterCreate(id); };

/** When an unpaid order ends, its Pay for Me link or community request ends with it. */
async function closeLinked(m: EntityManager, o: OrderRow, status: "CANCELLED" | "EXPIRED") {
  await releaseReservations(m, o.id); // an unpaid order that ends gives its deal portions and stock back
  if (o.payment_mode === "PAY_FOR_ME") await m.query(`UPDATE payment_requests SET status = $2 WHERE order_id = $1 AND status = 'OPEN'`, [o.id, status]);
  if (o.payment_mode === "COMMUNITY") await m.query(`UPDATE community_requests SET status = $2, closed_at = now(), reserved_until = NULL, reserved_payment_id = NULL WHERE order_id = $1 AND status = 'OPEN'`, [o.id, status]);
}

/** Completes a DELIVERY order (no code): by the delivery guy's link, the vendor, or the buyer. */
async function completeDelivery(m: EntityManager, o: OrderRow, by: "VENDOR" | "RIDER" | "CUSTOMER", userId: string | null,
  method: "RIDER_LINK" | "VENDOR_CONFIRMED" | "CUSTOMER_CONFIRMED", meta: RequestMeta) {
  if (o.fulfilment !== "DELIVERY") throw appError(ErrorCodes.ORDER_INVALID_STATUS, "Pickup orders are completed with the customer's collection code.", 409, "order_invalid_status");
  if (o.status !== "OUT_FOR_DELIVERY" && o.status !== "DELIVERY_ATTEMPTED") throw appError(ErrorCodes.ORDER_INVALID_STATUS, "Send the order out for delivery first.", 409, "order_invalid_status");
  const note = { RIDER_LINK: "Delivered (marked by the delivery guy)", VENDOR_CONFIRMED: "Delivered (marked by the vendor)", CUSTOMER_CONFIRMED: "Received (confirmed by the buyer)" }[method];
  await transition(m, o, "COMPLETED", by, userId, note, { handover_verified_at: new Date(), handover_method: method, rider_token_hash: null, rider_token_expires_at: null });
  await writeAuditLog({ actorUserId: userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_COMPLETED, entityType: "orders", entityId: o.id, summary: note, meta }, m);
  await tellCustomer(m, o, NotificationType.ORDER_COMPLETED, "Delivered. Enjoy your chop!", `Order ${o.code} is complete. Thank you for using ChooLink.${await reviewHint(m)}`);
}

/** SMS to the delivery guy (not a ChooLink user): who to call, where to go, and the link to mark it delivered. */
async function smsDeliveryGuy(m: EntityManager, o: OrderRow, phone: string, link: string, reason: string) {
  const where = [o.delivery_area, o.delivery_landmark].filter(Boolean).join(", ");
  await queueSms(m, {
    to: phone, eventType: "DELIVERY_ASSIGNED", orderId: o.id, dedupeKey: `delivery-guy:${o.id}:${reason}:${phone}`,
    body: `ChooLink delivery from ${o.vendor_name}: order ${orderRef(o)} for ${o.recipient_name}, ${o.recipient_phone}.${where ? ` ${where}.` : ""} Details and "Delivered" button: ${link}`,
  });
}

/** Writes the priced lines (and their extras) of an order. Deal portions are taken atomically here, so a capped deal can never be oversold. */
async function insertItems(m: EntityManager, orderId: string, lines: PricedCart["lines"]) {
  // Stock first (meals locked in id order), then deal portions (also in id order): the same order in every transaction, so no deadlocks.
  const stock = await reserveStock(m, lines.map((l) => ({ mealId: l.mealId, quantity: l.quantity })));
  const stockLeftToAssign = new Map(stock);
  const dealWant = new Map<string, { qty: number; name: string }>();
  for (const l of lines) if (l.dealId) dealWant.set(l.dealId, { qty: (dealWant.get(l.dealId)?.qty ?? 0) + l.quantity, name: l.mealName });
  for (const dealId of [...dealWant.keys()].sort()) {
    const w = dealWant.get(dealId)!;
    const got = rowsOf<{ id: string }>(await m.query(
      `UPDATE meal_deals SET portions_used = portions_used + $2
        WHERE id = $1 AND status = 'ACTIVE' AND ends_at > now() AND (max_portions IS NULL OR portions_used + $2 <= max_portions) RETURNING id`, [dealId, w.qty]));
    if (!got[0]) throw appError(ErrorCodes.MEAL_UNAVAILABLE, `The deal on ${w.name} just ended or ran out. Please check your cart again.`, 409, "deal_changed");
  }
  for (const [i, l] of lines.entries()) {
    const held = Math.min(stockLeftToAssign.get(l.mealId) ?? 0, l.quantity);
    if (held > 0) stockLeftToAssign.set(l.mealId, (stockLeftToAssign.get(l.mealId) ?? 0) - held);
    const item = rowsOf<{ id: string }>(await m.query(
      `INSERT INTO order_items (order_id, meal_id, meal_name, image_key, unit_price_pesewas, extras_unit_pesewas, quantity, line_total_pesewas, sort_order, deal_id, regular_unit_pesewas, deal_portions, stock_reserved, for_name, group_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, [orderId, l.mealId, l.mealName, l.imageKey, l.unitPrice, l.extrasUnit, l.quantity, l.lineTotal, i, l.dealId, l.regularUnit, l.dealId ? l.quantity : 0, held, l.forName, l.forUserId]))[0];
    for (const e of l.extras) {
      await m.query(`INSERT INTO order_item_extras (order_item_id, extra_id, option_id, option_label, extra_name, unit_price_pesewas, quantity) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [item.id, e.extraId, e.optionId, e.optionLabel, e.name, e.unitPrice, e.quantity]);
    }
  }
}

/** How long a started checkout counts as "someone may be paying right now" (the payment page is reused for this long). */
const CHECKOUT_ACTIVE_MINUTES = 30;

export const OrderService = {
  async quote(cart: CartInput, actor?: Actor) {
    const db = await getDataSource();
    // Priced and the fee worked out in one transaction, so both come from the same settings (never the cache).
    const { priced, fee } = await db.transaction(async (m) => { const priced = await priceCart(m, cart); return { priced, fee: await computeServiceFee(priced.total, m) }; });
    return quoteDto(addOwnStoreProblem(priced, actor), fee);
  },

  /**
   * Places an order from the current menu (prices fixed into the order snapshot) and starts the chosen way of paying:
   *  - SELF: returns a Paystack payment page right away;
   *  - PAY_FOR_ME: returns a private link to share (anyone holding it can pay, no account needed);
   *  - COMMUNITY: publishes a public meal request others can fund.
   */
  async create(actor: Actor, requested: CreateOrderInput, meta: RequestMeta, opts: { groupId?: string } = {}) {
    const db = await getDataSource();
    const created = await db.transaction(async (m) => {
      // A group order: the host's group is locked and its items read inside this same transaction (see lockGroupForPlacement).
      const group = opts.groupId ? await lockGroupForPlacement(m, opts.groupId, actor.userId) : null;
      if (group && requested.paymentMode === "COMMUNITY") throw Errors.validation([{ field: "paymentMode", message: "A group order is paid by you (SELF) or through a Pay for Me link" }], "A group order is paid by you (SELF) or through a Pay for Me link");
      const input: CreateOrderInput = group ? { ...requested, items: group.lines, fulfilment: group.fulfilment, deliveryZoneId: group.deliveryZoneId } : requested;
      const priced = addOwnStoreProblem(await priceCart(m, input), actor);
      assertOrderable(priced);
      const maxItems = await PlatformSettingService.value("orders.max_items", m);
      if (!group && priced.lines.length > maxItems) throw Errors.validation([{ field: "items", message: `An order can have at most ${maxItems} lines` }]);

      let delivery: DeliveryDetails | null = null;
      let recipientPhone = input.recipientPhone ?? actor.phone;
      if (input.fulfilment === "DELIVERY") {
        if (input.addressId) {
          const a = rowsOf<{ town: string | null; area: string; landmark: string | null; directions: string | null; map_url: string | null; latitude: string | null; longitude: string | null; recipient_phone: string | null }>(
            await m.query(`SELECT * FROM customer_addresses WHERE id = $1 AND user_id = $2`, [input.addressId, actor.userId]))[0];
          if (!a) throw Errors.notFound("Saved address");
          delivery = { town: a.town, area: a.area, landmark: a.landmark, directions: a.directions, mapUrl: a.map_url,
            latitude: a.latitude === null ? null : Number(a.latitude), longitude: a.longitude === null ? null : Number(a.longitude) };
          recipientPhone = input.recipientPhone ?? a.recipient_phone ?? actor.phone;
        } else if (input.delivery) delivery = input.delivery;
        else throw Errors.validation([{ field: "delivery", message: "Tell us where to deliver: choose a saved address or enter the area and a landmark" }]);
      }
      if (!recipientPhone) throw Errors.validation([{ field: "recipientPhone", message: "A phone number is needed so the vendor or delivery guy can reach you" }]);

      let paymentExpiresAt: Date;
      if (input.paymentMode === "SELF") paymentExpiresAt = new Date(Date.now() + (await PlatformSettingService.value("orders.unpaid_expiry_minutes", m)) * 60_000);
      else if (input.paymentMode === "PAY_FOR_ME") paymentExpiresAt = new Date(Date.now() + (await PlatformSettingService.value("pay_for_me.expiry_minutes", m)) * 60_000);
      else {
        await CommunityService.assertCanPost(m, actor);
        paymentExpiresAt = new Date(Date.now() + (await PlatformSettingService.value("community.expiry_hours", m)) * 3600_000);
      }

      const orderId = await insertOrder(m, {
        customer_user_id: actor.userId, vendor_id: priced.vendor.id, vendor_name: priced.vendor.name, payment_mode: input.paymentMode, fulfilment: input.fulfilment,
        delivery_zone_id: priced.zone?.id ?? null, delivery_zone_name: priced.zone?.name ?? null,
        delivery_town: delivery?.town ?? null, delivery_area: delivery?.area ?? null, delivery_landmark: delivery?.landmark ?? null, delivery_directions: delivery?.directions ?? null,
        delivery_map_url: delivery?.mapUrl ?? null, delivery_latitude: delivery?.latitude ?? null, delivery_longitude: delivery?.longitude ?? null,
        recipient_name: input.recipientName ?? `${actor.firstName} ${actor.lastName}`, recipient_phone: recipientPhone, customer_note: input.note ?? null,
        items_subtotal_pesewas: priced.itemsSubtotal, delivery_fee_pesewas: priced.deliveryFee, total_pesewas: priced.total,
        commission_rate_bps: priced.commissionRateBps, commission_pesewas: priced.commission, payment_expires_at: paymentExpiresAt, handover_code: input.fulfilment === "PICKUP" ? generateHandoverCode() : null,
        group_order_id: group?.id ?? null,
      });
      await insertItems(m, orderId, priced.lines);
      if (group) await markGroupPlaced(m, actor, group, orderId, priced.vendor.name, meta);
      await addEvent(m, orderId, "CREATED", "CUSTOMER", actor.userId, group ? `Group order "${group.title}" for ${group.people} ${group.people === 1 ? "person" : "people"}` : input.paymentMode === "SELF" ? null : input.paymentMode === "PAY_FOR_ME" ? "Pay for Me link created" : "Shared with the community");
      await writeAuditLog({ actorUserId: actor.userId, vendorId: priced.vendor.id, category: AuditCategory.ORDER, action: AuditAction.ORDER_CREATED, entityType: "orders", entityId: orderId,
        newValues: { total: priced.total, mode: input.paymentMode, fulfilment: input.fulfilment }, meta }, m);

      let link: unknown = null;
      if (input.paymentMode === "PAY_FOR_ME") link = await PayForMeService.createFor(m, actor, orderId, paymentExpiresAt, input.payForMe ?? {});
      if (input.paymentMode === "COMMUNITY") link = await CommunityService.createFor(m, actor, orderId, priced.total, paymentExpiresAt, input.community ?? {});
      return { orderId, link };
    });
    dispatchAfterCommit(); // low-stock alerts queued while the order was created

    const input = requested;
    let payment = null;
    if (input.paymentMode === "SELF") {
      payment = await PaymentService.start(created.orderId, { kind: "CUSTOMER", userId: actor.userId, name: `${actor.firstName} ${actor.lastName}`, email: actor.email, phone: actor.phone });
    }
    return { order: await this.getForCustomer(actor, created.orderId), payment, payForMe: input.paymentMode === "PAY_FOR_ME" ? created.link : null, community: input.paymentMode === "COMMUNITY" ? created.link : null };
  },

  /**
   * Customer changes what is in an order that nobody has paid for yet: quantities or extras of the meals already in it, or removing one
   * of them (typical for a community request or a Pay for Me link). New meals can never be added. Priced again from the current menu; same vendor, same pickup/delivery and zone.
   * Refused while someone may be paying (a reserved community request, or a payment page opened in the last 30 minutes), because the
   * amount must never change under a payer. Older unfinished payment pages are retired, so they can no longer be used.
   */
  async updateItems(actor: Actor, orderId: string, items: CartInput["items"], meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      if (o.status !== "AWAITING_PAYMENT" || o.payment_status !== "UNPAID") {
        throw appError(ErrorCodes.ORDER_INVALID_STATUS, "This order can no longer be changed because it has been paid or closed.", 409, "order_invalid_status");
      }
      const reserved = rowsOf<{ id: string }>(await m.query(
        `SELECT cr.id FROM community_requests cr JOIN payments p ON p.id = cr.reserved_payment_id
          WHERE cr.order_id = $1 AND cr.reserved_until > now() AND p.status = 'PENDING' FOR UPDATE OF cr`, [o.id]))[0];
      const active = rowsOf<{ id: string }>(await m.query(
        `SELECT id FROM payments WHERE order_id = $1 AND status = 'PENDING' AND created_at > now() - make_interval(mins => $2) LIMIT 1`, [o.id, CHECKOUT_ACTIVE_MINUTES]))[0];
      if (reserved || active) {
        throw appError(ErrorCodes.PAYMENT_IN_PROGRESS, o.payment_mode === "SELF"
          ? "A payment for this order was started a moment ago. Finish or close it, then try again in a few minutes."
          : "Someone may be paying for this meal right now. Try again in a few minutes.", 409, "payment_in_progress");
      }

      await releaseReservations(m, o.id); // this order's own reservation must not count against itself when it is priced again
      // Editing changes the meals already in the order (quantity, extras, removing one); it never adds a different meal.
      const current = new Set(rowsOf<{ meal_id: string }>(await m.query(`SELECT DISTINCT meal_id FROM order_items WHERE order_id = $1 AND meal_id IS NOT NULL`, [o.id])).map((r) => r.meal_id));
      const added = items.filter((i) => !current.has(i.mealId));
      if (added.length) {
        throw appError(ErrorCodes.ORDER_INVALID_STATUS, "You can only change the meals already in this order (quantity or extras) or remove one. To order something else, place a new order.",
          409, "order_edit_meal_not_in_order", added.map((i) => ({ field: "mealId", message: i.mealId })));
      }
      const priced = addOwnStoreProblem(await priceCart(m, { items, fulfilment: o.fulfilment, deliveryZoneId: o.delivery_zone_id }), actor);
      if (priced.vendor.id !== o.vendor_id) {
        throw appError(ErrorCodes.MIXED_VENDOR_CART, `This order is from ${o.vendor_name}. You can only add meals from the same vendor.`, 400, "mixed_vendor_cart");
      }
      assertOrderable(priced);
      const maxItems = await PlatformSettingService.value("orders.max_items", m);
      if (priced.lines.length > maxItems) throw Errors.validation([{ field: "items", message: `An order can have at most ${maxItems} lines` }]);

      // Old unfinished payment pages carry the old amount: retire them (a late success would not match and is flagged for a refund).
      await m.query(`UPDATE payments SET status = 'ABANDONED', failure_reason = 'Order changed before payment' WHERE order_id = $1 AND status = 'PENDING'`, [o.id]);
      await m.query(`DELETE FROM order_items WHERE order_id = $1`, [o.id]);
      await insertItems(m, o.id, priced.lines);
      await m.query(
        `UPDATE orders SET items_subtotal_pesewas = $2, delivery_fee_pesewas = $3, total_pesewas = $4, commission_rate_bps = $5, commission_pesewas = $6, row_version = row_version + 1
          WHERE id = $1`, [o.id, priced.itemsSubtotal, priced.deliveryFee, priced.total, priced.commissionRateBps, priced.commission]);
      if (o.payment_mode === "COMMUNITY") await m.query(`UPDATE community_requests SET target_pesewas = $2, updated_at = now() WHERE order_id = $1 AND status = 'OPEN'`, [o.id, priced.total]);
      await addEvent(m, o.id, "ITEMS_CHANGED", "CUSTOMER", actor.userId, `New total ${formatGhs(priced.total)}`);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_ITEMS_CHANGED, entityType: "orders", entityId: o.id,
        oldValues: { total: o.total_pesewas }, newValues: { total: priced.total, lines: priced.lines.length }, meta }, m);
    });
    dispatchAfterCommit();
    return this.getForCustomer(actor, orderId);
  },

  /** Opens (or reopens) the payment page for the customer's own order. */
  async pay(actor: Actor, orderId: string) {
    const db = await getDataSource();
    const o = await loadOrder(db, orderId);
    if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
    if (o.payment_mode !== "SELF") throw appError(ErrorCodes.ORDER_NOT_PAYABLE, "This order is paid through its shared link.", 409, "order_not_payable");
    return PaymentService.start(orderId, { kind: "CUSTOMER", userId: actor.userId, name: `${actor.firstName} ${actor.lastName}`, email: actor.email, phone: actor.phone });
  },

  async listForCustomer(actor: Actor, q: { page: number; limit: number; skip: number; active?: boolean }) {
    const db = await getDataSource();
    const where = `customer_user_id = $1 ${q.active === true ? `AND status NOT IN ('COMPLETED','REJECTED','CANCELLED','EXPIRED')` : q.active === false ? `AND status IN ('COMPLETED','REJECTED','CANCELLED','EXPIRED')` : ""}`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM orders WHERE ${where}`, [actor.userId]))[0].n;
    const rows = rowsOf<OrderRow>(await db.query(`SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`, [actor.userId, q.limit, q.skip]));
    return { items: await orderList(db, rows, "customer"), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async getForCustomer(actor: Actor, orderId: string) {
    const db = await getDataSource();
    const o = await loadOrder(db, orderId);
    if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order"); // never reveal someone else's order
    const detail = await orderDetail(db, o, "customer");
    return { ...detail, refunds: await RefundService.forOrder(o.id, "customer"), payForMe: o.payment_mode === "PAY_FOR_ME" ? await PayForMeService.forOrder(o.id) : null,
      community: o.payment_mode === "COMMUNITY" ? await CommunityService.forOrder(o.id) : null, review: await ReviewService.forOrder(o, actor.userId),
      support: { ...(await reportEligibility(db, { ...o, completed_at: (o as { completed_at?: Date | null }).completed_at ?? null })), whatsapp: await whatsappLink(o.code) } };
  },

  /** Customer changes where to deliver, until the food has left the kitchen. */
  async updateDelivery(actor: Actor, orderId: string, d: DeliveryDetails & { recipientPhone?: string | null; recipientName?: string | null }) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      if (o.fulfilment !== "DELIVERY") throw Errors.invalidState("This is a pickup order");
      if (!["AWAITING_PAYMENT", "AWAITING_ACCEPTANCE", "ACCEPTED", "PREPARING", "READY", "DELIVERY_ATTEMPTED"].includes(o.status)) throw Errors.invalidState("The delivery details can no longer be changed for this order");
      await m.query(
        `UPDATE orders SET delivery_town = $2, delivery_area = $3, delivery_landmark = $4, delivery_directions = $5, delivery_map_url = $6, delivery_latitude = $7, delivery_longitude = $8,
                recipient_phone = COALESCE($9, recipient_phone), recipient_name = COALESCE($10, recipient_name), row_version = row_version + 1 WHERE id = $1`,
        [o.id, d.town ?? null, d.area, d.landmark ?? null, d.directions ?? null, d.mapUrl ?? null, d.latitude ?? null, d.longitude ?? null, d.recipientPhone ?? null, d.recipientName ?? null]);
      await addEvent(m, o.id, "DELIVERY_DETAILS_CHANGED", "CUSTOMER", actor.userId, d.area);
      if (ACTIVE_PAID_STATUSES.includes(o.status)) {
        await notify(m, { type: NotificationType.VENDOR_NEW_ORDER, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Order ${o.code}: new delivery details`,
          body: `The customer changed the delivery location to ${d.area}${d.landmark ? `, ${d.landmark}` : ""}.`, url: `/vendor/orders/${o.id}`, dedupeKey: `delivery-change:${o.id}:${o.row_version}`, push: { urgency: "high" } });
      }
    });
    dispatchAfterCommit();
    return this.getForCustomer(actor, orderId);
  },

  /**
   * Customer cancels. Before payment: simply cancelled (and its shared link closed). Paid but not yet accepted: cancelled and refunded in
   * full. Once the vendor accepted, food may be cooking, so the customer can only ASK; the vendor decides (brief section 17).
   */
  async cancelByCustomer(actor: Actor, orderId: string, reason: string, meta: RequestMeta) {
    const db = await getDataSource();
    let refundId: string | null = null;
    let requested = false;
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      if (o.status === "AWAITING_PAYMENT") {
        await transition(m, o, "CANCELLED", "CUSTOMER", actor.userId, reason, { cancelled_by: "CUSTOMER", cancellation_reason: reason });
        await closeLinked(m, o, "CANCELLED");
      } else if (o.status === "AWAITING_ACCEPTANCE") {
        await transition(m, o, "CANCELLED", "CUSTOMER", actor.userId, reason, { cancelled_by: "CUSTOMER", cancellation_reason: reason });
        refundId = (await refundIfPaid(m, o, "Cancelled by the customer before the vendor accepted", "CUSTOMER", actor.userId, undefined, { customerToldHere: false }))?.id ?? null;
        await notify(m, { type: NotificationType.VENDOR_ORDER_CANCELLED, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Order ${o.code} was cancelled`,
          body: "The customer cancelled before you accepted. Nothing to prepare.", url: `/vendor/orders/${o.id}`, dedupeKey: `cust-cancel:${o.id}` });
      } else if (o.status === "ACCEPTED" || o.status === "PREPARING") {
        if (o.cancellation_requested_at) throw Errors.invalidState("You already asked to cancel. The vendor will decide shortly.");
        await m.query(`UPDATE orders SET cancellation_requested_at = now(), cancellation_request_reason = $2, row_version = row_version + 1 WHERE id = $1`, [o.id, reason]);
        await addEvent(m, o.id, "CANCELLATION_REQUESTED", "CUSTOMER", actor.userId, reason);
        await notify(m, { type: NotificationType.VENDOR_CANCELLATION_REQUESTED, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Order ${o.code}: customer asks to cancel`,
          body: `Reason: ${reason}. Approve (the customer is refunded) or decline.`, url: `/vendor/orders/${o.id}`, dedupeKey: `cancel-req:${o.id}`, push: { urgency: "high" } });
        requested = true;
      } else {
        throw appError(ErrorCodes.CANCELLATION_NOT_ALLOWED, "This order can no longer be cancelled. If something is wrong, contact ChooLink support.", 409, "cancellation_not_allowed");
      }
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_CANCELLED, entityType: "orders", entityId: o.id, summary: requested ? "Cancellation requested" : "Cancelled by customer", meta }, m);
    });
    dispatchAfterCommit();
    sendRefund(refundId);
    return { requested, order: await this.getForCustomer(actor, orderId) };
  },

  /* ─────────────────────────── Vendor side ─────────────────────────── */

  async listForVendor(actor: VendorActor, q: { page: number; limit: number; skip: number; status?: OrderStatus; bucket?: "active" | "history" | "new"; from?: Date; to?: Date; search?: string; date?: string }) {
    const db = await getDataSource();
    // Unpaid orders are not the vendor's business yet: they appear once paid.
    const where = [`vendor_id = $1`, `status NOT IN ('AWAITING_PAYMENT','EXPIRED')`, `NOT (status = 'CANCELLED' AND paid_at IS NULL)`];
    const args: unknown[] = [actor.vendor.vendorId];
    if (q.status) { args.push(q.status); where.push(`status = $${args.length}`); }
    if (q.bucket === "new") where.push(`status = 'AWAITING_ACCEPTANCE'`);
    if (q.bucket === "active") where.push(`status IN ('AWAITING_ACCEPTANCE','ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY','DELIVERY_ATTEMPTED')`);
    if (q.bucket === "history") where.push(`status IN ('COMPLETED','REJECTED','CANCELLED')`);
    if (q.from) { args.push(q.from); where.push(`paid_at >= $${args.length}`); }
    if (q.to) { args.push(q.to); where.push(`paid_at < $${args.length}`); }
    // The business day (Africa/Accra) the order belongs to: its daily-number day, or the day it was paid for orders that have no number.
    if (q.date) { args.push(q.date); where.push(`COALESCE(daily_date, (paid_at AT TIME ZONE 'Africa/Accra')::date) = $${args.length}::date`); }
    // One search box: daily number ("6" finds 06), otherwise order reference, the name on the order, or a meal in it. Only this vendor's orders are ever searched.
    const term = q.search?.trim().slice(0, 60);
    if (term) {
      if (/^\d{1,4}$/.test(term)) {
        // Only digits (up to 4): the vendor is typing an order number. Match that number exactly, so "6" does not drag in every reference containing a 6.
        args.push(parseInt(term, 10));
        where.push(`daily_number = $${args.length}`);
      } else {
        args.push(`%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        const like = `$${args.length}`;
        where.push(`(code ILIKE ${like} OR recipient_name ILIKE ${like} OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.meal_name ILIKE ${like}))`);
      }
    }
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM orders WHERE ${w}`, args))[0].n;
    const rows = rowsOf<OrderRow>(await db.query(
      `SELECT * FROM orders WHERE ${w} ORDER BY CASE status WHEN 'AWAITING_ACCEPTANCE' THEN 0 ELSE 1 END, accept_by NULLS LAST, paid_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, q.limit, q.skip]));
    return { items: await orderList(db, rows, "vendor"), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async getForVendor(actor: VendorActor, orderId: string) {
    const db = await getDataSource();
    const o = await loadOrder(db, orderId);
    if (o.vendor_id !== actor.vendor.vendorId || o.status === "AWAITING_PAYMENT" || o.status === "EXPIRED") throw Errors.notFound("Order");
    return orderDetail(db, o, "vendor");
  },

  /** Runs a vendor action on a locked order of THIS vendor. */
  async vendorAction(actor: VendorActor, orderId: string, fn: (m: EntityManager, o: OrderRow) => Promise<string | null | void>) {
    const db = await getDataSource();
    let refundId: string | null = null;
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.vendor_id !== actor.vendor.vendorId || o.status === "AWAITING_PAYMENT" || o.status === "EXPIRED") throw Errors.notFound("Order");
      refundId = (await fn(m, o)) ?? null;
    });
    dispatchAfterCommit();
    sendRefund(refundId);
    return this.getForVendor(actor, orderId);
  },

  accept(actor: VendorActor, orderId: string, meta: RequestMeta) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      if (o.status === "AWAITING_ACCEPTANCE" && o.accept_by && new Date(o.accept_by) < new Date(Date.now() - 5_000)) {
        throw appError(ErrorCodes.ORDER_INVALID_STATUS, "The time to accept this order has passed; the payment will be refunded.", 409, "acceptance_window_passed");
      }
      // The number is taken in this same transaction, after the status checks: a refused or rolled-back accept never uses one up.
      if (o.status !== "AWAITING_ACCEPTANCE") throw appError(ErrorCodes.ORDER_INVALID_STATUS, `This order is ${label(o.status)} and cannot be moved to accepted.`, 409, "order_invalid_status");
      const no = formatDailyNumber(await assignDailyNumber(m, o));
      await transition(m, o, "ACCEPTED", "VENDOR", actor.userId, `Order number ${no}`);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_ACCEPTED, entityType: "orders", entityId: o.id,
        summary: `Order ${o.code} accepted as number ${no}`, newValues: { reference: o.code, orderNumber: no, orderNumberDate: ymd(o.daily_date ?? null) }, meta }, m);
      await tellCustomer(m, o, NotificationType.ORDER_ACCEPTED, `Order accepted. Your order number is ${no}`,
        `${o.vendor_name} accepted your order. Order number: ${no} (reference ${o.code}). Your chop is being prepared! Quote number ${no} when you collect.`, { urgency: "high" });
    });
  },

  reject(actor: VendorActor, orderId: string, reason: string, meta: RequestMeta) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      await transition(m, o, "REJECTED", "VENDOR", actor.userId, reason, { rejection_reason: reason, rejection_kind: "VENDOR" });
      const refund = await refundIfPaid(m, o, `Rejected by ${o.vendor_name}: ${reason}`, "VENDOR", actor.userId);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_REJECTED, entityType: "orders", entityId: o.id, summary: reason, meta }, m);
      await tellCustomer(m, o, NotificationType.ORDER_REJECTED, "Order rejected", `${o.vendor_name} rejected order ${o.code} (${reason}).${refundLine(refund, o)}`,
        { sms: `ChooLink: ${o.vendor_name} rejected order ${o.code}.${refundSms(refund, o)}` });
      return refund?.id ?? null;
    });
  },

  /** The vendor cannot finish an accepted order (ran out, emergency): cancelled and refunded in full. */
  cancelByVendor(actor: VendorActor, orderId: string, reason: string, meta: RequestMeta) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      if (!["ACCEPTED", "PREPARING", "READY"].includes(o.status)) throw appError(ErrorCodes.CANCELLATION_NOT_ALLOWED, "Only accepted orders that have not left the kitchen can be cancelled by the vendor. Use reject for new orders.", 409, "cancellation_not_allowed");
      await transition(m, o, "CANCELLED", "VENDOR", actor.userId, reason, { cancelled_by: "VENDOR", cancellation_reason: reason });
      const refund = await refundIfPaid(m, o, `Cancelled by ${o.vendor_name}: ${reason}`, "VENDOR", actor.userId);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_CANCELLED, entityType: "orders", entityId: o.id, summary: reason, meta }, m);
      await tellCustomer(m, o, NotificationType.ORDER_CANCELLED, "Order cancelled", `${o.vendor_name} had to cancel order ${o.code} (${reason}).${refundLine(refund, o)}`,
        { sms: `ChooLink: ${o.vendor_name} cancelled order ${o.code}.${refundSms(refund, o)}` });
      return refund?.id ?? null;
    });
  },

  decideCancellation(actor: VendorActor, orderId: string, approve: boolean, note: string | null, meta: RequestMeta) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      if (!o.cancellation_requested_at) throw Errors.invalidState("The customer has not asked to cancel this order");
      if (approve) {
        await transition(m, o, "CANCELLED", "VENDOR", actor.userId, note ?? "Cancellation approved", { cancelled_by: "CUSTOMER", cancellation_reason: o.cancellation_request_reason, cancellation_requested_at: null });
        const refund = await refundIfPaid(m, o, "Cancellation approved by the vendor", "VENDOR", actor.userId);
        await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_CANCELLED, entityType: "orders", entityId: o.id, summary: "Cancellation approved", meta }, m);
        await tellCustomer(m, o, NotificationType.CANCELLATION_DECIDED, "Cancellation approved", `${o.vendor_name} cancelled order ${o.code} as you asked.${refundLine(refund, o)}`,
          { sms: refund ? `ChooLink: order ${o.code} was cancelled as you asked.${refundSms(refund, o)}` : undefined });
        return refund?.id ?? null;
      }
      await m.query(`UPDATE orders SET cancellation_requested_at = NULL, row_version = row_version + 1 WHERE id = $1`, [o.id]);
      await addEvent(m, o.id, "CANCELLATION_DECLINED", "VENDOR", actor.userId, note);
      await tellCustomer(m, o, NotificationType.CANCELLATION_DECIDED, "Cancellation declined", `${o.vendor_name} is already preparing order ${o.code}${note ? `: ${note}` : ""}. Contact support if there is a problem.`);
      return null;
    });
  },

  markPreparing(actor: VendorActor, orderId: string) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      await assignDailyNumber(m, o); // orders accepted before daily numbers existed get theirs now; a no-op otherwise
      await transition(m, o, "PREPARING", "VENDOR", actor.userId);
      await tellCustomer(m, o, NotificationType.ORDER_PREPARING, "Your chop is being prepared!", `${o.vendor_name} has started on order ${orderRef(o)}.`);
    });
  },

  markReady(actor: VendorActor, orderId: string) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      const no = await assignDailyNumber(m, o); // orders accepted before daily numbers existed get theirs now; a no-op otherwise
      await transition(m, o, "READY", "VENDOR", actor.userId);
      if (o.fulfilment === "PICKUP") {
        await tellCustomer(m, o, NotificationType.ORDER_READY, "Ready for pickup", `Order number ${formatDailyNumber(no)} (${o.code}) is ready at ${o.vendor_name}. Tell the vendor your order number and give your 2-digit collection code ${o.handover_code} when you collect it.`,
          { sms: readyPickupSms(o.vendor_name, no, o.handover_code ?? ""), urgency: "high" });
      } else {
        await tellCustomer(m, o, NotificationType.ORDER_READY, "Order ready", `Order ${orderRef(o)} is packed and waiting for the delivery guy.`);
      }
    });
  },

  /**
   * Hands a delivery order to the vendor's delivery guy (name and phone required). Delivery orders have no code: the buyer and the
   * delivery guy reach each other by phone. The buyer gets the delivery guy's name and phone by SMS; the delivery guy gets the buyer's
   * name, phone and directions by SMS, with a link to the delivery page where he marks the order delivered.
   */
  async dispatch(actor: VendorActor, orderId: string, guy: { name: string; phone: string }) {
    const token = randomToken(24);
    const link = `${env.frontendUrl}/delivery/${token}`;
    const dto = await this.vendorAction(actor, orderId, async (m, o) => {
      if (o.fulfilment !== "DELIVERY") throw Errors.invalidState("Pickup orders are not sent out for delivery");
      await assignDailyNumber(m, o);
      await transition(m, o, "OUT_FOR_DELIVERY", "VENDOR", actor.userId, `Delivery guy: ${guy.name} (${guy.phone})`, {
        rider_name: guy.name, rider_phone: guy.phone, rider_token_hash: sha256Hex(token), rider_token_expires_at: new Date(Date.now() + DELIVERY_LINK_HOURS * 3600_000),
      });
      await tellCustomer(m, o, NotificationType.ORDER_OUT_FOR_DELIVERY, "On the way!", `Order ${orderRef(o)} is on its way with ${guy.name} (${guy.phone}). Call them if you need to.`,
        { sms: `ChooLink: order ${orderRef(o)} from ${o.vendor_name} is on the way. Delivery guy: ${guy.name}, ${guy.phone}. Call them if you need to.`, urgency: "high" });
      await smsDeliveryGuy(m, o, guy.phone, link, "dispatch");
    });
    return { order: dto, deliveryLink: link, deliveryLinkToken: token, deliveryLinkExpiresInHours: DELIVERY_LINK_HOURS };
  },

  /** The delivery guy could not find the customer: never marked delivered (brief section 15). */
  attemptFailed(actor: VendorActor, orderId: string, note: string) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      await transition(m, o, "DELIVERY_ATTEMPTED", "VENDOR", actor.userId, note, { delivery_attempts: o.delivery_attempts + 1, last_delivery_attempt_note: note });
      await tellCustomer(m, o, NotificationType.ORDER_DELIVERY_ATTEMPTED, "The delivery guy could not find you", `Order ${o.code}: ${note}. Please call ${o.rider_name ?? "the delivery guy"}${o.rider_phone ? ` on ${o.rider_phone}` : ""} or update your directions.`,
        { sms: `ChooLink: the delivery guy could not find you for order ${o.code}.${o.rider_phone ? ` Call ${o.rider_name ?? "him"} on ${o.rider_phone}` : " Please call the vendor"} or update your directions in the app.`, urgency: "high" });
    });
  },

  redispatch(actor: VendorActor, orderId: string) {
    return this.vendorAction(actor, orderId, async (m, o) => {
      if (o.status !== "DELIVERY_ATTEMPTED") throw Errors.invalidState("Only an order whose delivery attempt failed can be sent out again");
      await transition(m, o, "OUT_FOR_DELIVERY", "VENDOR", actor.userId, "Sent out again");
      await tellCustomer(m, o, NotificationType.ORDER_OUT_FOR_DELIVERY, "On the way again", `Order ${o.code} is on its way again${o.rider_phone ? ` with ${o.rider_name} (${o.rider_phone})` : ""}.`,
        o.rider_phone ? { sms: `ChooLink: order ${o.code} is on the way again. Delivery guy: ${o.rider_name}, ${o.rider_phone}.`, urgency: "high" } : undefined);
    });
  },

  /** Completes a PICKUP order after checking the customer's 2-digit collection code (attempts are capped, then an administrator must step in). */
  async completeWithCode(actor: VendorActor, orderId: string, code: string, meta: RequestMeta, orderNumber?: string | null) {
    const outcome = await this.verifyCollectionCode(orderId, code, actor, meta, orderNumber);
    if (!outcome.ok) throw appError(outcome.locked ? ErrorCodes.HANDOVER_LOCKED : ErrorCodes.HANDOVER_CODE_INVALID, outcome.message, outcome.locked ? 423 : 400, outcome.locked ? "handover_locked" : "handover_code_invalid");
    return this.getForVendor(actor, orderId);
  },

  /** Vendor marks a DELIVERY order delivered (e.g. the delivery guy phoned to confirm). */
  async markDelivered(actor: VendorActor, orderId: string, meta: RequestMeta) {
    await this.vendorAction(actor, orderId, (m, o) => completeDelivery(m, o, "VENDOR", actor.userId, "VENDOR_CONFIRMED", meta));
    return this.getForVendor(actor, orderId);
  },

  /** Delivery link (no sign-in): the delivery guy marks the order delivered. The token identifies one order for a few hours. */
  async completeByDeliveryGuy(token: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const row = rowsOf<{ id: string; rider_token_hash: string }>(await m.query(
        `SELECT id, rider_token_hash FROM orders WHERE rider_token_hash = $1 AND rider_token_expires_at > now() AND status IN ('OUT_FOR_DELIVERY','DELIVERY_ATTEMPTED') FOR UPDATE`, [sha256Hex(token)]))[0];
      if (!row || !safeEqualHex(row.rider_token_hash, sha256Hex(token))) throw Errors.notFound("Delivery");
      await completeDelivery(m, await loadOrder(m, row.id, true), "RIDER", null, "RIDER_LINK", meta);
    });
    dispatchAfterCommit();
    return { delivered: true };
  },

  /** The buyer confirms they received a DELIVERY order. */
  async confirmReceived(actor: Actor, orderId: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.customer_user_id !== actor.userId) throw Errors.notFound("Order");
      await completeDelivery(m, o, "CUSTOMER", actor.userId, "CUSTOMER_CONFIRMED", meta);
    });
    dispatchAfterCommit();
    return this.getForCustomer(actor, orderId);
  },

  /** What the delivery guy sees from the SMS link: who to call and where to go. */
  async deliveryView(token: string) {
    const db = await getDataSource();
    const o = rowsOf<OrderRow & { vendor_phone: string | null }>(await db.query(
      `SELECT o.*, v.phone AS vendor_phone FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE o.rider_token_hash = $1 AND o.rider_token_expires_at > now()`, [sha256Hex(token)]))[0];
    if (!o) throw Errors.notFound("Delivery");
    return { code: o.code, orderNumber: o.daily_number === null ? null : formatDailyNumber(o.daily_number), status: o.status, vendorName: o.vendor_name, vendorPhone: o.vendor_phone, deliveryGuyName: o.rider_name,
      buyerName: o.recipient_name, buyerPhone: o.recipient_phone, customerNote: o.customer_note,
      delivery: { town: o.delivery_town, area: o.delivery_area, landmark: o.delivery_landmark, directions: o.delivery_directions, mapUrl: o.delivery_map_url,
        latitude: o.delivery_latitude === null ? null : Number(o.delivery_latitude), longitude: o.delivery_longitude === null ? null : Number(o.delivery_longitude) } };
  },

  /** Pickup only. Wrong attempts are counted in their own transaction (so they survive the failed request); success completes the order. */
  async verifyCollectionCode(orderId: string, code: string, actor: VendorActor, meta: RequestMeta, orderNumber?: string | null)
    : Promise<{ ok: true } | { ok: false; locked: boolean; message: string }> {
    const db = await getDataSource();
    const max = await PlatformSettingService.value("orders.handover_max_attempts");
    const res = await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (o.vendor_id !== actor.vendor.vendorId) throw Errors.notFound("Order");
      if (o.fulfilment !== "PICKUP") throw appError(ErrorCodes.ORDER_INVALID_STATUS, "Delivery orders have no code. Mark the order delivered instead.", 409, "order_invalid_status");
      if (o.status !== "READY") throw appError(ErrorCodes.ORDER_INVALID_STATUS, "Mark the order ready before handing it over.", 409, "order_invalid_status");
      // The vendor's screen says which order number it is handing over; if that is not THIS order the code is not even tried (no attempt is counted).
      if (orderNumber && (o.daily_number === null || parseInt(orderNumber, 10) !== o.daily_number)) throw appError(ErrorCodes.ORDER_INVALID_STATUS, "That order number does not match this order. Open the order again and check the number.", 409, "order_number_mismatch");
      if (o.handover_attempts >= max) return { ok: false as const, locked: true, message: "Too many wrong codes. ChooLink support must confirm this handover." };
      if (!o.handover_code || !/^\d{2}$/.test(code) || code !== o.handover_code) {
        await m.query(`UPDATE orders SET handover_attempts = handover_attempts + 1 WHERE id = $1`, [o.id]);
        await addEvent(m, o.id, "HANDOVER_CODE_WRONG", "VENDOR", actor.userId);
        const left = max - o.handover_attempts - 1;
        return { ok: false as const, locked: left <= 0, message: left > 0 ? `Wrong code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong codes. ChooLink support must confirm this handover." };
      }
      await transition(m, o, "COMPLETED", "VENDOR", actor.userId, "Collected", { handover_verified_at: new Date(), handover_method: "CODE" });
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_COMPLETED, entityType: "orders", entityId: o.id,
        summary: `Collected: order ${o.code}${o.daily_number !== null ? `, number ${formatDailyNumber(o.daily_number)}` : ""}`,
        newValues: { reference: o.code, orderNumber: o.daily_number === null ? null : formatDailyNumber(o.daily_number), method: "CODE" }, meta }, m);
      await tellCustomer(m, o, NotificationType.ORDER_COMPLETED, "Collected. Enjoy your chop!", `Order ${orderRef(o)} is complete. Thank you for using ChooLink.${await reviewHint(m)}`);
      return { ok: true as const };
    });
    dispatchAfterCommit();
    return res;
  },

  /* ─────────────────────────── Administrator ─────────────────────────── */

  async listForAdmin(q: { page: number; limit: number; skip: number; status?: string; vendorId?: string; customerId?: string; search?: string; from?: Date; to?: Date; mode?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    const p = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (q.status) where.push(`status = ${p(q.status)}`);
    if (q.vendorId) where.push(`vendor_id = ${p(q.vendorId)}`);
    if (q.customerId) where.push(`customer_user_id = ${p(q.customerId)}`);
    if (q.mode) where.push(`payment_mode = ${p(q.mode)}`);
    if (q.search) { const s = p(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(code ILIKE ${s} OR vendor_name ILIKE ${s} OR recipient_phone ILIKE ${s})`); }
    if (q.from) where.push(`created_at >= ${p(q.from)}`);
    if (q.to) where.push(`created_at < ${p(q.to)}`);
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM orders ${w}`, args))[0].n;
    const rows = rowsOf<OrderRow>(await db.query(`SELECT * FROM orders ${w} ORDER BY created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    return { items: (await orderList(db, rows, "vendor")).map((d, i) => ({ ...d, customerUserId: rows[i].customer_user_id })), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async getForAdmin(orderId: string) {
    const db = await getDataSource();
    const o = await loadOrder(db, orderId);
    const payments = (await db.query(`SELECT reference, status, payer_kind, payer_name, amount_pesewas, service_fee_pesewas, service_fee_bps, is_duplicate, needs_review, paid_at, created_at FROM payments WHERE order_id = $1 ORDER BY created_at`, [o.id])) as Record<string, unknown>[];
    return { ...(await orderDetail(db, o, "admin")), payments, refunds: await RefundService.forOrder(o.id) };
  },

  /** Administrator cancels any order that is not finished, with a full or partial refund when it was paid. */
  async cancelByAdmin(actor: Actor, orderId: string, reason: string, refundAmount: number | undefined, meta: RequestMeta) {
    const db = await getDataSource();
    let refundId: string | null = null;
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      if (FINAL_STATUSES.includes(o.status)) throw Errors.invalidState("This order is already finished");
      await transition(m, o, "CANCELLED", "ADMIN", actor.userId, reason, { cancelled_by: "ADMIN", cancellation_reason: reason });
      if (o.payment_status === "UNPAID") await closeLinked(m, o, "CANCELLED");
      const refund = await refundIfPaid(m, o, `Cancelled by ChooLink: ${reason}`, "ADMIN", actor.userId, refundAmount);
      refundId = refund?.id ?? null;
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_CANCELLED, entityType: "orders", entityId: o.id, summary: reason, newValues: { refundAmount }, meta }, m);
      await tellCustomer(m, o, NotificationType.ORDER_CANCELLED, "Order cancelled", `ChooLink cancelled order ${o.code}: ${reason}.${refundLine(refund, o)}`,
        { sms: refund ? `ChooLink cancelled order ${o.code}.${refundSms(refund, o)}` : undefined });
      await notify(m, { type: NotificationType.VENDOR_ORDER_CANCELLED, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Order ${o.code} cancelled by ChooLink`, body: reason, url: `/vendor/orders/${o.id}`, dedupeKey: `admin-cancel:${o.id}` });
    });
    dispatchAfterCommit();
    sendRefund(refundId);
    return this.getForAdmin(orderId);
  },

  /** Support confirmed the handover another way (code lost, too many wrong codes). */
  async completeByAdmin(actor: Actor, orderId: string, note: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      await transition(m, o, "COMPLETED", "ADMIN", actor.userId, note, { handover_verified_at: new Date(), handover_method: "ADMIN_OVERRIDE", rider_token_hash: null });
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_HANDOVER_OVERRIDE, entityType: "orders", entityId: o.id, summary: note, meta }, m);
    });
    dispatchAfterCommit();
    return this.getForAdmin(orderId);
  },

  async resetHandoverAttempts(actor: Actor, orderId: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const o = await loadOrder(m, orderId, true);
      await m.query(`UPDATE orders SET handover_attempts = 0 WHERE id = $1`, [o.id]);
      await addEvent(m, o.id, "HANDOVER_UNLOCKED", "ADMIN", actor.userId);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: o.vendor_id, category: AuditCategory.ORDER, action: AuditAction.ORDER_HANDOVER_OVERRIDE, entityType: "orders", entityId: o.id, summary: "Handover attempts reset", meta }, m);
    });
    return this.getForAdmin(orderId);
  },

  /* ─────────────────────────── Background jobs ─────────────────────────── */

  /** Paid orders the vendor did not accept in time are rejected and refunded automatically. */
  async rejectTimedOut(): Promise<{ rejected: number; reminded: number }> {
    const db = await getDataSource();
    // Last call: one high-priority push + in-app alert shortly before an order would time out (claimed once per order). The reminder must fall
    // on a tick that still comes before the deadline, so the window is as long as the interval between ticks (at least 2 minutes), and an order
    // with under 30 seconds left is not worth a push.
    const leadMinutes = Math.max(2, env.cronIntervalMinutes);
    const reminded = await db.transaction(async (m) => {
      const rows = rowsOf<{ id: string; code: string; vendor_id: string; total_pesewas: number; accept_by: Date }>(await m.query(
        `UPDATE orders SET accept_reminded_at = now()
          WHERE id IN (SELECT id FROM orders WHERE status = 'AWAITING_ACCEPTANCE' AND accept_reminded_at IS NULL AND accept_by > now() + interval '30 seconds'
                         AND accept_by <= now() + make_interval(mins => $1::int) AND paid_at <= now() - interval '1 minute' ORDER BY accept_by LIMIT 100 FOR UPDATE SKIP LOCKED)
         RETURNING id, code, vendor_id, total_pesewas, accept_by`, [leadMinutes]));
      for (const o of rows) {
        const secs = Math.max(0, Math.round((new Date(o.accept_by).getTime() - Date.now()) / 1000));
        await notify(m, { type: NotificationType.VENDOR_ORDER_REMINDER, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id,
          title: `Order ${o.code} is still waiting`, body: `Accept it in the next ${secs >= 90 ? `${Math.round(secs / 60)} minutes` : `${secs} seconds`} or it will be refunded to the customer.`,
          url: `/vendor/orders/${o.id}`, dedupeKey: `accept-reminder:${o.id}`, push: { urgency: "high", ttlSeconds: Math.max(30, secs), topic: topicFor("o", o.id) },
          data: { orderId: o.id, orderCode: o.code, totalGhs: pesewasToGhs(o.total_pesewas), acceptBy: o.accept_by, sound: "new-order", reminder: true } });
      }
      return rows.length;
    });
    if (reminded) dispatchAfterCommit();
    const due = (await db.query(`SELECT id FROM orders WHERE status = 'AWAITING_ACCEPTANCE' AND accept_by < now() ORDER BY accept_by LIMIT 100`)) as { id: string }[];
    let rejected = 0;
    for (const { id } of due) {
      let refundId: string | null = null;
      await db.transaction(async (m) => {
        const o = await loadOrder(m, id, true);
        if (o.status !== "AWAITING_ACCEPTANCE" || !o.accept_by || new Date(o.accept_by) >= new Date()) return;
        await transition(m, o, "REJECTED", "SYSTEM", null, "The vendor did not respond in time", { rejection_reason: "The vendor did not respond in time", rejection_kind: "TIMEOUT" });
        const refund = await refundIfPaid(m, o, "The vendor did not accept the order in time", "SYSTEM", null);
        refundId = refund?.id ?? null;
        await tellCustomer(m, o, NotificationType.ORDER_REJECTED, "Order not accepted in time", `${o.vendor_name} did not respond to order ${o.code} in time.${refundLine(refund, o)}`,
          { sms: `ChooLink: ${o.vendor_name} did not accept order ${o.code} in time.${refundSms(refund, o)}` });
        await notify(m, { type: NotificationType.VENDOR_ORDER_TIMED_OUT, userIds: await vendorMemberIds(m, o.vendor_id), vendorId: o.vendor_id, title: `Order ${o.code} timed out`,
          body: "It was not accepted in time and the payment will be refunded. Pause new orders when you are too busy.", url: `/vendor/orders/${o.id}`, dedupeKey: `timeout:${o.id}` });
        rejected += 1;
      });
      sendRefund(refundId);
    }
    if (rejected) dispatchAfterCommit();
    return { rejected, reminded };
  },

  /** Unpaid orders (and their Pay for Me / community requests) expire after their deadline. */
  async expireUnpaid(): Promise<{ expired: number }> {
    const db = await getDataSource();
    const due = (await db.query(`SELECT id FROM orders WHERE status = 'AWAITING_PAYMENT' AND payment_expires_at < now() ORDER BY payment_expires_at LIMIT 200`)) as { id: string }[];
    let expired = 0;
    for (const { id } of due) {
      await db.transaction(async (m) => {
        const o = await loadOrder(m, id, true);
        if (o.status !== "AWAITING_PAYMENT" || !o.payment_expires_at || new Date(o.payment_expires_at) >= new Date()) return;
        // A payment page may still be open: leave the order alone while a payment is in flight (the reconcile job settles it).
        const inFlight = rowsOf(await m.query(`SELECT 1 FROM payments WHERE order_id = $1 AND status = 'PENDING' AND created_at > now() - interval '20 minutes' LIMIT 1`, [o.id]));
        if (inFlight.length) return;
        await transition(m, o, "EXPIRED", "SYSTEM", null, "Not paid in time");
        await closeLinked(m, o, "EXPIRED");
        if (o.payment_mode !== "SELF") {
          await tellCustomer(m, o, NotificationType.ORDER_EXPIRED, o.payment_mode === "PAY_FOR_ME" ? "Your Pay for Me link expired" : "Your community request ended",
            `Order ${o.code} was not paid in time, so it was closed. You can place it again.`);
        }
        expired += 1;
      });
    }
    if (expired) dispatchAfterCommit();
    return { expired };
  },
};
