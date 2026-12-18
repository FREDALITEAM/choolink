import type { EntityManager } from "typeorm";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { commissionFor, ghsToPesewas, percentToBps, pesewasToGhs } from "@/lib/money/money";
import { serviceFeeDto, type ServiceFee } from "@/modules/payment/serviceFee";
import { extraDisplayName } from "@/modules/menu/extraName";
import { storeState } from "@/utils/helpers/storeHours";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { commissionRateFor, loadHours, type VendorRow } from "@/modules/vendor/vendor.service";

/** `optionId` picks one of the extra's prices. It may be left out only when the extra has a single price. */
export interface CartLineInput { mealId: string; quantity: number; extras: { extraId: string; optionId?: string | null; quantity: number }[]
  /** Group orders only: who this line is for (name shown to the store) and which member it belongs to. */
  forName?: string | null; forUserId?: string | null }

export interface CartInput { items: CartLineInput[]; fulfilment: "PICKUP" | "DELIVERY"; deliveryZoneId?: string | null }

export interface PricedLine {
  mealId: string; mealName: string; imageKey: string | null; unitPrice: number; extrasUnit: number; quantity: number; lineTotal: number;
  extras: { extraId: string; optionId: string; optionLabel: string | null; name: string; unitPrice: number; quantity: number }[];
  /** Set when the meal is sold at a vendor deal price: the deal, the regular menu price (for "was") and when the deal ends. */
  dealId: string | null; regularUnit: number | null; dealEndsAt: Date | null;
  /** Set when a deal is on but too few portions are left for this line, so the line is at the regular price. */
  dealNote: string | null;
  forName: string | null; forUserId: string | null;
}
/** "2026-12-26" -> "27 December" (the day after the last closed day). */
function dayAfter(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}
export interface Problem { code: "STORE_CLOSED" | "MEAL_UNAVAILABLE" | "INSUFFICIENT_STOCK" | "EXTRA_UNAVAILABLE" | "FULFILMENT_UNAVAILABLE" | "MIN_ORDER" | "NOT_SELLING" | "OWN_STORE"; message: string; mealId?: string; extraId?: string }
export interface PricedCart {
  vendor: VendorRow; lines: PricedLine[]; itemsSubtotal: number; deliveryFee: number; total: number;
  commissionRateBps: number; commission: number; zone: { id: string; name: string } | null; problems: Problem[];
}

/**
 * Prices a cart from the CURRENT menu, server-side (prices sent by the app are never trusted). One vendor per order (brief section 14).
 * Problems (closed store, sold-out meal, unavailable extra) are collected rather than thrown, so the quote endpoint can show all of them;
 * order creation and payment refuse while any problem remains.
 */
export async function priceCart(m: EntityManager, cart: CartInput): Promise<PricedCart> {
  const mealIds = [...new Set(cart.items.map((i) => i.mealId))];
  const meals = (await m.query(
    `SELECT m.id, m.vendor_id, m.name, m.price_pesewas, m.is_available, m.is_archived, m.stock_quantity,
            (SELECT card_key FROM meal_images i WHERE i.meal_id = m.id ORDER BY sort_order, created_at LIMIT 1) AS card_key,
            ld.id AS deal_id, ld.deal_price_pesewas AS deal_price, ld.remaining AS deal_remaining, ld.ends_at AS deal_ends_at
       FROM meals m LEFT JOIN live_meal_deals ld ON ld.meal_id = m.id WHERE m.id = ANY($1::uuid[])`, [mealIds])) as { id: string; vendor_id: string; name: string; price_pesewas: number; is_available: boolean; is_archived: boolean; stock_quantity: number | null; card_key: string | null;
      deal_id: string | null; deal_price: number | null; deal_remaining: number | null; deal_ends_at: Date | null }[];
  const stockOn = (await PlatformSettingService.value("menu.stock_tracking", m)) === true;
  const stockWanted = new Map<string, number>();
  for (const it of cart.items) stockWanted.set(it.mealId, (stockWanted.get(it.mealId) ?? 0) + it.quantity);
  const dealLeft = new Map(meals.filter((x) => x.deal_id).map((x) => [x.id, x.deal_remaining]));
  const byId = new Map(meals.map((x) => [x.id, x]));
  const missing = mealIds.filter((id) => !byId.has(id) || byId.get(id)!.is_archived);
  if (missing.length) throw appError(ErrorCodes.MEAL_UNAVAILABLE, "Some meals in your cart are no longer on the menu. Remove them and try again.", 409, "meal_unavailable", missing.map((id) => ({ field: "mealId", message: id })));
  const vendorIds = new Set(meals.map((x) => x.vendor_id));
  if (vendorIds.size !== 1) throw appError(ErrorCodes.MIXED_VENDOR_CART, "An order can only contain meals from one vendor. Place a separate order for each vendor.", 400, "mixed_vendor_cart");
  const vendorId = meals[0].vendor_id;

  const vendor = (await m.query(`SELECT vendors.*, vendor_closed_until(vendors.id) AS closed_until, vendor_closed_reason(vendors.id) AS closed_reason FROM vendors WHERE id = $1`, [vendorId]) as VendorRow[])[0];
  const problems: Problem[] = [];
  if (vendor.status !== "VERIFIED" || vendor.payout_status !== "ACTIVE") problems.push({ code: "NOT_SELLING", message: `${vendor.name} is not taking orders on ChooLink right now.` });
  else {
    const state = storeState(vendor, await loadHours(m, vendorId));
    if (!state.canOrder) problems.push({ code: "STORE_CLOSED", message: state.reason === "PAUSED" ? `${vendor.name} has paused new orders for now.`
      : state.reason === "CLOSED_HOLIDAY" ? `${vendor.name} is closed${state.closedReason ? ` (${state.closedReason})` : ""} and is back on ${dayAfter(state.closedUntil!)}.` : `${vendor.name} is closed right now.` });
  }

  const extraIds = [...new Set(cart.items.flatMap((i) => i.extras.map((e) => e.extraId)))];
  const extras = extraIds.length
    ? (await m.query(`SELECT id, meal_id, name, max_quantity, is_available, is_archived FROM meal_extras WHERE id = ANY($1::uuid[])`, [extraIds])) as
      { id: string; meal_id: string; name: string; max_quantity: number; is_available: boolean; is_archived: boolean }[]
    : [];
  const extraById = new Map(extras.map((e) => [e.id, e]));
  const options = extras.length
    ? (await m.query(`SELECT id, extra_id, label, price_pesewas, is_available, is_archived FROM meal_extra_options WHERE extra_id = ANY($1::uuid[]) ORDER BY sort_order, created_at`, [extras.map((e) => e.id)])) as
      { id: string; extra_id: string; label: string | null; price_pesewas: number; is_available: boolean; is_archived: boolean }[]
    : [];
  const optionById = new Map(options.map((o) => [o.id, o]));
  const activeOptions = (extraId: string) => options.filter((o) => o.extra_id === extraId && !o.is_archived);

  const lines: PricedLine[] = [];
  for (const item of cart.items) {
    const meal = byId.get(item.mealId)!;
    if (!meal.is_available) problems.push({ code: "MEAL_UNAVAILABLE", message: `${meal.name} is sold out.`, mealId: meal.id });
    else if (stockOn && meal.stock_quantity !== null && stockWanted.get(meal.id)! > meal.stock_quantity && !problems.some((p) => p.code === "INSUFFICIENT_STOCK" && p.mealId === meal.id)) {
      problems.push({ code: "INSUFFICIENT_STOCK", message: `Only ${meal.stock_quantity} ${meal.name} left. Lower the quantity.`, mealId: meal.id });
    }
    const lineExtras: PricedLine["extras"] = [];
    const pickedPerExtra = new Map<string, number>();
    const pickedOptions = new Set<string>();
    for (const e of item.extras) {
      const x = extraById.get(e.extraId);
      if (!x || x.meal_id !== meal.id || x.is_archived) {
        throw appError(ErrorCodes.EXTRA_UNAVAILABLE, `An extra chosen for ${meal.name} is not offered any more.`, 409, "extra_unavailable", [{ field: "extraId", message: e.extraId }]);
      }
      // Which price of the extra: the one chosen, or the only one it has. An extra with several prices cannot be ordered without choosing.
      let opt: (typeof options)[number] | undefined;
      if (e.optionId) {
        opt = optionById.get(e.optionId);
        if (!opt || opt.extra_id !== x.id || opt.is_archived) {
          throw appError(ErrorCodes.EXTRA_UNAVAILABLE, `The price chosen for ${x.name} on ${meal.name} is not offered any more.`, 409, "extra_unavailable", [{ field: "optionId", message: e.optionId }]);
        }
      } else {
        const active = activeOptions(x.id);
        if (active.length === 0) throw appError(ErrorCodes.EXTRA_UNAVAILABLE, `An extra chosen for ${meal.name} is not offered any more.`, 409, "extra_unavailable", [{ field: "extraId", message: e.extraId }]);
        if (active.length > 1) { const msg = `Choose a price for ${x.name} (${active.map((o) => o.label).join(", ")})`; throw Errors.validation([{ field: "optionId", message: msg }], msg); }
        opt = active[0];
      }
      if (pickedOptions.has(opt.id)) { const msg = `${extraDisplayName(x.name, opt.label)} is listed twice for ${meal.name}. Use quantity instead.`; throw Errors.validation([{ field: "optionId", message: msg }], msg); }
      pickedOptions.add(opt.id);
      // The limit is per extra, however its prices are mixed: at most max_quantity of "Chicken" in total, whichever portions.
      const totalPicked = (pickedPerExtra.get(x.id) ?? 0) + e.quantity;
      pickedPerExtra.set(x.id, totalPicked);
      if (totalPicked > x.max_quantity) throw appError(ErrorCodes.EXTRA_UNAVAILABLE, `You can add at most ${x.max_quantity} × ${x.name}.`, 400, "extra_quantity");
      if (!x.is_available || !opt.is_available) problems.push({ code: "EXTRA_UNAVAILABLE", message: `${extraDisplayName(x.name, opt.label)} for ${meal.name} is not available right now.`, mealId: meal.id, extraId: x.id });
      lineExtras.push({ extraId: x.id, optionId: opt.id, optionLabel: opt.label, name: x.name, unitPrice: opt.price_pesewas, quantity: e.quantity });
    }
    const extrasUnit = lineExtras.reduce((s, e) => s + e.unitPrice * e.quantity, 0);
    // Deal price: only when the deal is on now AND enough portions are left for this line (a line is never split between two prices).
    let unit = meal.price_pesewas; let dealId: string | null = null; let regularUnit: number | null = null; let dealEndsAt: Date | null = null; let dealNote: string | null = null;
    if (meal.deal_id && meal.deal_price !== null) {
      const left = dealLeft.get(meal.id) ?? null;
      if (left === null || item.quantity <= left) {
        unit = meal.deal_price; dealId = meal.deal_id; regularUnit = meal.price_pesewas; dealEndsAt = meal.deal_ends_at;
        if (left !== null) dealLeft.set(meal.id, left - item.quantity);
      } else dealNote = left > 0 ? `Only ${left} portion${left === 1 ? "" : "s"} left at the deal price of ${meal.name}, so this line is at the regular price. Lower the quantity to ${left} to get the deal.` : `The deal on ${meal.name} has just run out.`;
    }
    lines.push({ mealId: meal.id, mealName: meal.name, imageKey: meal.card_key, unitPrice: unit, extrasUnit, quantity: item.quantity,
      lineTotal: (unit + extrasUnit) * item.quantity, extras: lineExtras, dealId, regularUnit, dealEndsAt, dealNote, forName: item.forName ?? null, forUserId: item.forUserId ?? null });
  }
  const itemsSubtotal = lines.reduce((s, l) => s + l.lineTotal, 0);

  let deliveryFee = 0;
  let zone: PricedCart["zone"] = null;
  if (cart.fulfilment === "PICKUP" && !vendor.pickup_enabled) problems.push({ code: "FULFILMENT_UNAVAILABLE", message: `${vendor.name} does not offer pickup.` });
  if (cart.fulfilment === "DELIVERY") {
    if (!vendor.delivery_enabled) problems.push({ code: "FULFILMENT_UNAVAILABLE", message: `${vendor.name} does not deliver.` });
    else if (!cart.deliveryZoneId) throw appError(ErrorCodes.FULFILMENT_UNAVAILABLE, "Choose your delivery area.", 400, "delivery_zone_required");
    else {
      const z = (await m.query(`SELECT id, name, fee_pesewas, min_order_pesewas FROM delivery_zones WHERE id = $1 AND vendor_id = $2 AND is_active`, [cart.deliveryZoneId, vendorId])) as
        { id: string; name: string; fee_pesewas: number; min_order_pesewas: number }[];
      if (!z[0]) throw appError(ErrorCodes.FULFILMENT_UNAVAILABLE, `${vendor.name} does not deliver to that area any more. Choose another one.`, 409, "delivery_zone_unavailable");
      deliveryFee = z[0].fee_pesewas;
      zone = { id: z[0].id, name: z[0].name };
      if (itemsSubtotal < z[0].min_order_pesewas) problems.push({ code: "MIN_ORDER", message: `Delivery to ${z[0].name} needs an order of at least GH₵${pesewasToGhs(z[0].min_order_pesewas)}.` });
    }
  }

  // Settings are typed in percent and cedis; the maths runs in basis points and pesewas so it stays exact.
  const rate = commissionRateFor(vendor, percentToBps(await PlatformSettingService.value("commission.rate_percent", m)));
  const commission = commissionFor(itemsSubtotal, rate, ghsToPesewas(await PlatformSettingService.value("commission.min_ghs", m)));
  return { vendor, lines, itemsSubtotal, deliveryFee, total: itemsSubtotal + deliveryFee, commissionRateBps: rate, commission, zone, problems };
}

/** Throws when any problem would stop the order (used at order creation and again when payment starts). */
/**
 * Owners and staff of a vendor cannot order from that vendor (for themselves, through Pay for Me or the community):
 * it would let other people's money reach the vendor with no meal changing hands, and inflate Trending/Popular.
 * They can still order from every other vendor.
 */
export function addOwnStoreProblem(p: PricedCart, actor: { memberships: readonly { vendorId: string }[] } | null | undefined) {
  if (actor?.memberships.some((x) => x.vendorId === p.vendor.id)) {
    p.problems.unshift({ code: "OWN_STORE", message: `You can't order from ${p.vendor.name} because you run or work at this store.` });
  }
  return p;
}

export function assertOrderable(p: { problems: Problem[] }) {
  if (!p.problems.length) return;
  const first = p.problems.find((x) => x.code === "OWN_STORE") ?? p.problems[0];
  if (first.code === "OWN_STORE") throw appError(ErrorCodes.OWN_STORE_ORDER, first.message, 403, "own_store_order");
  const def = first.code === "STORE_CLOSED" || first.code === "NOT_SELLING" ? ErrorCodes.STORE_CLOSED
    : first.code === "EXTRA_UNAVAILABLE" ? ErrorCodes.EXTRA_UNAVAILABLE : first.code === "MEAL_UNAVAILABLE" ? ErrorCodes.MEAL_UNAVAILABLE : ErrorCodes.FULFILMENT_UNAVAILABLE;
  throw appError(def, first.message, 409, first.code.toLowerCase(), p.problems.map((x) => ({ field: x.extraId ?? x.mealId ?? "order", message: x.message })));
}

/**
 * Quote shown to the customer before checkout (no prices from the app are trusted). Commission is internal and never shown.
 * totalGhs is the order total; when the customer pays the Paystack fee, serviceFeeGhs is added on top and payableTotalGhs is what they will be charged.
 */
export function quoteDto(p: PricedCart, fee: ServiceFee) {
  return {
    vendor: { id: p.vendor.id, name: p.vendor.name, slug: p.vendor.slug },
    lines: p.lines.map((l) => ({ mealId: l.mealId, mealName: l.mealName, unitPriceGhs: pesewasToGhs(l.unitPrice), extrasUnitGhs: pesewasToGhs(l.extrasUnit),
      quantity: l.quantity, lineTotalGhs: pesewasToGhs(l.lineTotal),
      deal: l.dealId ? { regularUnitPriceGhs: pesewasToGhs(l.regularUnit ?? l.unitPrice), endsAt: l.dealEndsAt } : null, dealNote: l.dealNote, extras: l.extras.map((e) => ({ extraId: e.extraId, optionId: e.optionId, optionLabel: e.optionLabel, name: e.name, displayName: extraDisplayName(e.name, e.optionLabel),
        unitPriceGhs: pesewasToGhs(e.unitPrice), quantity: e.quantity })) })),
    itemsSubtotalGhs: pesewasToGhs(p.itemsSubtotal), deliveryFeeGhs: pesewasToGhs(p.deliveryFee), totalGhs: pesewasToGhs(p.total), ...serviceFeeDto(p.total, fee),
    deliveryZone: p.zone, canOrder: p.problems.length === 0, problems: p.problems,
  };
}
