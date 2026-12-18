import { getDataSource } from "@/database/data-source";
import { CustomAppError } from "@/lib/errors/customAppError";
import { Errors } from "@/lib/errors/errors";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import type { Actor } from "@/lib/auth/actor";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { addOwnStoreProblem, priceCart, type CartInput, type CartLineInput, type PricedCart } from "./pricing";

/**
 * "Order again". Builds a fresh cart from a past order of the customer's, and nothing else: no order, no payment, no hold on stock.
 * Nothing from the old order is trusted for money: every meal, extra and price is read from the CURRENT menu (priceCart, the same
 * code the quote and the order use), and the old prices are only used to tell the customer what changed. Whatever can no longer be
 * ordered is dropped and listed in `removed`; whatever is sold out right now stays in the cart, flagged, and checkout stays closed
 * (`canCheckout: false`) until the customer fixes it. The returned `cart` goes straight into POST /orders/quote.
 */
interface OldItem { id: string; meal_id: string; meal_name: string; unit_price_pesewas: number; extras_unit_pesewas: number; quantity: number }
interface OldExtra { order_item_id: string; extra_id: string; extra_name: string; option_id: string | null; option_label: string | null; unit_price_pesewas: number; quantity: number }

export async function buildReorder(actor: Actor & { memberships: readonly { vendorId: string }[] }, orderId: string) {
  if ((await PlatformSettingService.value("reorder.enabled")) !== true) throw Errors.invalidState("Order again is switched off at the moment");
  const db = await getDataSource();
  const o = rowsOf<{ id: string; code: string; customer_user_id: string; vendor_id: string; fulfilment: "PICKUP" | "DELIVERY"; delivery_zone_id: string | null }>(await db.query(
    `SELECT id, code, customer_user_id, vendor_id, fulfilment, delivery_zone_id FROM orders WHERE id = $1`, [orderId]))[0];
  if (!o || o.customer_user_id !== actor.userId) throw Errors.notFound("Order"); // never reveal someone else's order
  const items = rowsOf<OldItem>(await db.query(`SELECT id, meal_id, meal_name, unit_price_pesewas, extras_unit_pesewas, quantity FROM order_items WHERE order_id = $1 ORDER BY sort_order, id`, [orderId]));
  if (items.length === 0) throw Errors.invalidState("This order has no meals to order again");
  const oldExtras = rowsOf<OldExtra>(await db.query(
    `SELECT order_item_id, extra_id, extra_name, option_id, option_label, unit_price_pesewas, quantity FROM order_item_extras WHERE order_item_id = ANY($1::uuid[]) ORDER BY id`, [items.map((i) => i.id)]));

  // ── what exists today ──
  const meals = rowsOf<{ id: string; vendor_id: string; name: string; is_archived: boolean }>(await db.query(`SELECT id, vendor_id, name, is_archived FROM meals WHERE id = ANY($1::uuid[])`, [[...new Set(items.map((i) => i.meal_id))]]));
  const mealById = new Map(meals.map((x) => [x.id, x]));
  const extraIds = [...new Set(oldExtras.map((e) => e.extra_id))];
  const extras = extraIds.length ? rowsOf<{ id: string; meal_id: string; name: string; max_quantity: number; is_archived: boolean }>(await db.query(`SELECT id, meal_id, name, max_quantity, is_archived FROM meal_extras WHERE id = ANY($1::uuid[])`, [extraIds])) : [];
  const extraById = new Map(extras.map((e) => [e.id, e]));
  const options = extras.length ? rowsOf<{ id: string; extra_id: string; is_archived: boolean }>(await db.query(`SELECT id, extra_id, is_archived FROM meal_extra_options WHERE extra_id = ANY($1::uuid[])`, [extras.map((e) => e.id)])) : [];
  const optionById = new Map(options.map((x) => [x.id, x]));

  const removed: { mealName: string; reason: string; message: string }[] = [];
  const changes: string[] = [];
  const kept: { old: OldItem; line: CartLineInput }[] = [];
  for (const it of items) {
    const meal = mealById.get(it.meal_id);
    if (!meal || meal.is_archived) { removed.push({ mealName: it.meal_name, reason: "MEAL_REMOVED", message: `${it.meal_name} is no longer on the menu.` }); continue; }
    const picked = new Map<string, number>();
    const lineExtras: CartLineInput["extras"] = [];
    const seen = new Set<string>();
    for (const e of oldExtras.filter((x) => x.order_item_id === it.id)) {
      const x = extraById.get(e.extra_id);
      const label = e.option_label ? `${e.extra_name} (${e.option_label})` : e.extra_name;
      if (!x || x.meal_id !== meal.id || x.is_archived) { changes.push(`${label} is no longer offered with ${meal.name}, so it was left out.`); continue; }
      let optionId = e.option_id;
      if (optionId) {
        const op = optionById.get(optionId);
        if (!op || op.extra_id !== x.id || op.is_archived) { changes.push(`The price you chose for ${label} is no longer offered, so it was left out.`); continue; }
      } else {
        const active = options.filter((op) => op.extra_id === x.id && !op.is_archived);
        if (active.length !== 1) { changes.push(`${label} has changed, so it was left out. Add it again if you still want it.`); continue; }
        optionId = active[0].id;
      }
      if (seen.has(optionId)) continue;
      seen.add(optionId);
      const room = x.max_quantity - (picked.get(x.id) ?? 0);
      const qty = Math.min(e.quantity, room);
      if (qty <= 0) { changes.push(`${label} could not be added again (limit ${x.max_quantity}).`); continue; }
      if (qty < e.quantity) changes.push(`${x.name}: only ${x.max_quantity} allowed now, so the quantity was reduced.`);
      picked.set(x.id, (picked.get(x.id) ?? 0) + qty);
      lineExtras.push({ extraId: x.id, optionId, quantity: qty });
    }
    kept.push({ old: it, line: { mealId: meal.id, quantity: it.quantity, extras: lineExtras } });
  }

  const vendorRow = rowsOf<{ id: string; name: string; slug: string; logo_key: string | null }>(await db.query(`SELECT id, name, slug, logo_key FROM vendors WHERE id = $1`, [o.vendor_id]))[0];
  const base = { orderCode: o.code, vendor: vendorRow ? { id: vendorRow.id, name: vendorRow.name, slug: vendorRow.slug, logoUrl: resolveImageUrl(vendorRow.logo_key) } : null };
  if (kept.length === 0) return { ...base, cart: null, lines: [], removed, changes, problems: [], itemsSubtotalGhs: "0.00", fulfilment: o.fulfilment, deliveryZoneId: null, needsDeliveryArea: false, canCheckout: false };

  // ── price it from the current menu ──
  let fulfilment: "PICKUP" | "DELIVERY" = o.fulfilment;
  let zoneId = o.fulfilment === "DELIVERY" ? o.delivery_zone_id : null;
  let needsDeliveryArea = false;
  const attempt = async (cart: CartInput) => db.transaction(async (m) => priceCart(m, cart));
  let priced: PricedCart;
  try {
    try {
      priced = await attempt({ items: kept.map((k) => k.line), fulfilment, deliveryZoneId: zoneId });
    } catch (e) {
      if (e instanceof CustomAppError && (e.errorKey === "delivery_zone_unavailable" || e.errorKey === "delivery_zone_required") && fulfilment === "DELIVERY") {
        // The old delivery area is gone: price as pickup so the rest can be shown, and tell the app to ask for a delivery area again.
        changes.push("The delivery area of your last order is not available any more. Choose a delivery area (or pickup) before paying.");
        needsDeliveryArea = true; zoneId = null;
        priced = await attempt({ items: kept.map((k) => k.line), fulfilment: "PICKUP", deliveryZoneId: null });
        fulfilment = "DELIVERY";
      } else throw e;
    }
  } catch (e) {
    if (e instanceof CustomAppError) return { ...base, cart: null, lines: [], removed, changes: [...changes, e.message], problems: [], itemsSubtotalGhs: "0.00", fulfilment: o.fulfilment, deliveryZoneId: null, needsDeliveryArea: false, canCheckout: false };
    throw e;
  }
  addOwnStoreProblem(priced, actor);
  // Priced as pickup only to show the rest of the cart; a missing pickup option is not a problem the customer should see here.
  if (needsDeliveryArea) priced.problems = priced.problems.filter((p) => p.code !== "FULFILMENT_UNAVAILABLE");

  const lines = priced.lines.map((l, i) => {
    const old = kept[i].old;
    const was = old.unit_price_pesewas + old.extras_unit_pesewas, now = l.unitPrice + l.extrasUnit;
    const sold = priced.problems.some((p) => (p.code === "MEAL_UNAVAILABLE" || p.code === "INSUFFICIENT_STOCK") && p.mealId === l.mealId);
    const extraOut = priced.problems.some((p) => p.code === "EXTRA_UNAVAILABLE" && p.mealId === l.mealId);
    if (now !== was) changes.push(`${l.mealName} now costs GH₵${pesewasToGhs(now)} (was GH₵${pesewasToGhs(was)}).`);
    return {
      mealId: l.mealId, name: l.mealName, imageUrl: resolveImageUrl(l.imageKey), quantity: l.quantity,
      unitPriceGhs: pesewasToGhs(l.unitPrice), extrasUnitGhs: pesewasToGhs(l.extrasUnit), lineTotalGhs: pesewasToGhs(l.lineTotal),
      previousUnitTotalGhs: pesewasToGhs(was), deal: l.dealId ? { regularUnitPriceGhs: pesewasToGhs(l.regularUnit ?? l.unitPrice), endsAt: l.dealEndsAt } : null, dealNote: l.dealNote, priceChange: now > was ? "UP" : now < was ? "DOWN" : null,
      status: sold ? "SOLD_OUT" : extraOut ? "EXTRA_UNAVAILABLE" : "OK",
      extras: l.extras.map((x) => ({ extraId: x.extraId, optionId: x.optionId, name: x.name, optionLabel: x.optionLabel, quantity: x.quantity, unitPriceGhs: pesewasToGhs(x.unitPrice) })),
    };
  });
  const cart: CartInput = { fulfilment: needsDeliveryArea ? "DELIVERY" : fulfilment, deliveryZoneId: zoneId, items: kept.map((k) => k.line) };
  return {
    ...base, cart, lines, removed, changes, problems: priced.problems.map((p) => ({ code: p.code, message: p.message, mealId: p.mealId ?? null, extraId: p.extraId ?? null })),
    itemsSubtotalGhs: pesewasToGhs(priced.itemsSubtotal), fulfilment: cart.fulfilment, deliveryZoneId: zoneId, needsDeliveryArea,
    canCheckout: lines.length > 0 && priced.problems.length === 0 && !needsDeliveryArea,
  };
}
