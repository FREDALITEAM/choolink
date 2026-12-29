import { randomInt } from "node:crypto";
import { env } from "@/config/env";
import { getDataSource } from "@/database/data-source";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { computeServiceFee, serviceFeeDto } from "@/modules/payment/serviceFee";
import { extraDisplayName } from "@/modules/menu/extraName";
import { addOwnStoreProblem, priceCart, type CartLineInput, type PricedCart, type Problem } from "@/modules/order/pricing";
import { OrderService, type CreateOrderInput } from "@/modules/order/order.service";
import { loadItems, loadMembers, lockGroup, memberLabels, shortName, splitShares, type GroupRow, type Runner } from "./groupOrder.shared";

const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = () => Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
const MAX_OPEN_PER_HOST = 5;
const MAX_LINES_PER_PERSON = 10;
/** Things that only matter when the host places the whole order, not while one person is choosing their own meals. */
const LATER: Problem["code"][] = ["STORE_CLOSED", "MIN_ORDER", "FULFILMENT_UNAVAILABLE", "NOT_SELLING"];
const link = (code: string) => `${env.frontendUrl}/g/${code}`;
const shareFor = (g: Pick<GroupRow, "code" | "title">, vendorName: string) => {
  const url = link(g.code); const text = `Join our group order "${g.title}" from ${vendorName} on ChooLink and add what you want:`;
  return { url, text, whatsappUrl: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` };
};

async function settings(m?: Runner) {
  const get = (k: string) => PlatformSettingService.value(k as never, m as never);
  return { enabled: (await get("group_orders.enabled")) === true, maxPeople: Number(await get("group_orders.max_people")), maxHours: Number(await get("group_orders.max_hours")), maxQty: Number(await get("group_orders.max_qty_per_person")) };
}
const isOpen = (g: Pick<GroupRow, "status" | "closes_at">) => g.status === "OPEN" && new Date(g.closes_at).getTime() > Date.now();
const notFound = () => Errors.notFound("Group order");
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

async function loadForMember(m: Runner, id: string, userId: string) {
  const g = rowsOf<GroupRow>(await m.query(`SELECT * FROM group_orders WHERE id = $1`, [id]))[0];
  if (!g) throw notFound();
  const mem = rowsOf<{ x: number }>(await m.query(`SELECT 1 AS x FROM group_order_members WHERE group_id = $1 AND user_id = $2`, [id, userId]))[0];
  if (!mem) throw notFound();
  return g;
}

/** What the group page shows. While open it is priced live from the current menu; once placed it shows what the order really charged. */
async function view(m: Runner, g: GroupRow, viewerId: string) {
  const vendor = rowsOf<{ id: string; name: string; slug: string }>(await m.query(`SELECT id, name, slug FROM vendors WHERE id = $1`, [g.vendor_id]))[0];
  const zone = g.delivery_zone_id ? rowsOf<{ id: string; name: string; fee_pesewas: number }>(await m.query(`SELECT id, name, fee_pesewas FROM delivery_zones WHERE id = $1`, [g.delivery_zone_id]))[0] ?? null : null;
  const members = await loadMembers(m, g.id); const labels = memberLabels(members);
  const host = members.find((x) => x.user_id === g.host_user_id);

  type ItemDto = { id: string; mealId: string | null; mealName: string; quantity: number; unitPriceGhs: string | null; extrasUnitGhs: string | null; lineTotalGhs: string | null;
    deal: { regularUnitPriceGhs: string } | null; extras: { name: string; displayName: string; optionLabel: string | null; quantity: number; unitPriceGhs: string }[]; unavailable: boolean; note: string | null };
  const byUser = new Map<string, { dto: ItemDto; pesewas: number }[]>();
  const push = (uid: string, dto: ItemDto, pesewas: number) => byUser.set(uid, [...(byUser.get(uid) ?? []), { dto, pesewas }]);
  const blockers: string[] = [];
  let itemsSubtotal = 0; let deliveryFee = 0; let total = 0; let fee: ReturnType<typeof serviceFeeDto> | null = null;
  let order: { id: string; code: string; status: string; paymentStatus: string } | null = null;

  if (g.status === "PLACED" && g.order_id) {
    const o = rowsOf<{ id: string; code: string; status: string; payment_status: string; items_subtotal_pesewas: number; delivery_fee_pesewas: number; total_pesewas: number }>(
      await m.query(`SELECT id, code, status, payment_status, items_subtotal_pesewas, delivery_fee_pesewas, total_pesewas FROM orders WHERE id = $1`, [g.order_id]))[0];
    if (o) {
      order = { id: o.id, code: o.code, status: o.status, paymentStatus: o.payment_status };
      itemsSubtotal = o.items_subtotal_pesewas; deliveryFee = o.delivery_fee_pesewas; total = o.total_pesewas;
      const items = rowsOf<{ id: string; meal_id: string | null; meal_name: string; unit_price_pesewas: number; extras_unit_pesewas: number; quantity: number; line_total_pesewas: number; regular_unit_pesewas: number | null; group_user_id: string | null }>(
        await m.query(`SELECT id, meal_id, meal_name, unit_price_pesewas, extras_unit_pesewas, quantity, line_total_pesewas, regular_unit_pesewas, group_user_id FROM order_items WHERE order_id = $1 ORDER BY sort_order`, [o.id]));
      const ex = items.length ? rowsOf<{ order_item_id: string; extra_name: string; option_label: string | null; quantity: number; unit_price_pesewas: number }>(
        await m.query(`SELECT order_item_id, extra_name, option_label, quantity, unit_price_pesewas FROM order_item_extras WHERE order_item_id = ANY($1::uuid[])`, [items.map((i) => i.id)])) : [];
      for (const i of items) {
        if (!i.group_user_id) continue;
        push(i.group_user_id, { id: i.id, mealId: i.meal_id, mealName: i.meal_name, quantity: i.quantity, unitPriceGhs: pesewasToGhs(i.unit_price_pesewas), extrasUnitGhs: pesewasToGhs(i.extras_unit_pesewas), lineTotalGhs: pesewasToGhs(i.line_total_pesewas),
          deal: i.regular_unit_pesewas ? { regularUnitPriceGhs: pesewasToGhs(i.regular_unit_pesewas) } : null, unavailable: false, note: null,
          extras: ex.filter((e) => e.order_item_id === i.id).map((e) => ({ name: e.extra_name, displayName: extraDisplayName(e.extra_name, e.option_label), optionLabel: e.option_label, quantity: e.quantity, unitPriceGhs: pesewasToGhs(e.unit_price_pesewas) })) }, i.line_total_pesewas);
      }
    }
  } else {
    const rows = await loadItems(m, g.id);
    const usable = rows.filter((r) => !r.is_archived && r.meal_vendor_id === g.vendor_id);
    let priced: PricedCart | null = null;
    if (g.status === "OPEN" && usable.length) {
      const cart: CartLineInput[] = usable.map((r) => ({ mealId: r.meal_id, quantity: r.quantity, extras: (r.extras ?? []).map((e) => ({ extraId: e.extraId, optionId: e.optionId ?? null, quantity: e.quantity })), forUserId: r.user_id }));
      try { priced = await priceCart(m as never, { items: cart, fulfilment: g.fulfilment, deliveryZoneId: g.delivery_zone_id }); if (priced.lines.length !== usable.length) priced = null; }
      catch (e) { blockers.push(String((e as { message?: string }).message ?? "The order cannot be priced right now")); }
    }
    for (const [k, r] of usable.entries()) {
      const l = priced?.lines[k];
      push(r.user_id, { id: r.id, mealId: r.meal_id, mealName: r.meal_name, quantity: r.quantity, unitPriceGhs: l ? pesewasToGhs(l.unitPrice) : null, extrasUnitGhs: l ? pesewasToGhs(l.extrasUnit) : null,
        lineTotalGhs: l ? pesewasToGhs(l.lineTotal) : null, deal: l?.dealId ? { regularUnitPriceGhs: pesewasToGhs(l.regularUnit ?? l.unitPrice) } : null, unavailable: false, note: l?.dealNote ?? null,
        extras: (l?.extras ?? []).map((e) => ({ name: e.name, displayName: extraDisplayName(e.name, e.optionLabel), optionLabel: e.optionLabel, quantity: e.quantity, unitPriceGhs: pesewasToGhs(e.unitPrice) })) }, l?.lineTotal ?? 0);
    }
    for (const r of rows) if (r.is_archived || r.meal_vendor_id !== g.vendor_id) {
      push(r.user_id, { id: r.id, mealId: r.meal_id, mealName: r.meal_name, quantity: r.quantity, unitPriceGhs: null, extrasUnitGhs: null, lineTotalGhs: null, deal: null, extras: [], unavailable: true, note: "No longer on the menu" }, 0);
      blockers.push(`${labels.get(r.user_id) ?? "Someone"}: ${r.meal_name} is no longer on the menu`);
    }
    if (priced) {
      itemsSubtotal = priced.itemsSubtotal; deliveryFee = priced.deliveryFee; total = priced.total;
      for (const p of priced.problems) blockers.push(p.message);
      fee = serviceFeeDto(total, await computeServiceFee(total, m as never));
    }
  }

  const shares = splitShares(members.map((x) => ({ userId: x.user_id, itemsPesewas: (byUser.get(x.user_id) ?? []).reduce((s, i) => s + i.pesewas, 0) })), deliveryFee);
  if (g.status === "OPEN" && !isOpen(g)) blockers.unshift("This group order has closed.");
  if (g.status === "OPEN" && ![...byUser.values()].some((a) => a.length)) blockers.push("Nobody has added a meal yet.");
  const share = g.status === "OPEN" ? shareFor(g, vendor.name) : null;
  return {
    id: g.id, code: g.code, title: g.title, status: g.status, fulfilment: g.fulfilment, closesAt: g.closes_at, placedAt: g.placed_at, createdAt: g.created_at,
    isHost: viewerId === g.host_user_id, hostName: host ? shortName(host.first_name, host.last_name) : null,
    vendor, deliveryZone: zone ? { id: zone.id, name: zone.name, feeGhs: pesewasToGhs(zone.fee_pesewas) } : null, share,
    open: isOpen(g), order,
    members: members.map((x) => {
      const s = shares.find((z) => z.userId === x.user_id)!;
      return { userId: x.user_id, name: labels.get(x.user_id)!, isHost: x.user_id === g.host_user_id, isYou: x.user_id === viewerId, joinedAt: x.joined_at,
        items: (byUser.get(x.user_id) ?? []).map((i) => i.dto), itemsTotalGhs: pesewasToGhs(s.itemsPesewas), deliveryShareGhs: pesewasToGhs(s.deliveryPesewas), totalGhs: pesewasToGhs(s.totalPesewas) };
    }),
    totals: { itemsSubtotalGhs: pesewasToGhs(itemsSubtotal), deliveryFeeGhs: pesewasToGhs(deliveryFee), totalGhs: pesewasToGhs(total), ...(fee ?? {}) },
    canPlace: viewerId === g.host_user_id && g.status === "OPEN" && blockers.length === 0, placeBlockers: viewerId === g.host_user_id && g.status === "OPEN" ? [...new Set(blockers)] : [],
  };
}

export const GroupOrderService = {
  async create(actor: Actor, input: { vendorId: string; title: string; fulfilment: "PICKUP" | "DELIVERY"; deliveryZoneId?: string | null; closesInMinutes?: number }, meta: RequestMeta) {
    void meta;
    const db = await getDataSource();
    const title = clean(input.title);
    if (title.length < 2) throw Errors.validation([{ field: "title", message: "Give the group a name" }], "Give the group a name");
    const id = await db.transaction(async (m) => {
      const s = await settings(m);
      if (!s.enabled) throw Errors.invalidState("Group orders are switched off right now.");
      const mins = input.closesInMinutes ?? 60;
      if (mins < 10 || mins > s.maxHours * 60) throw Errors.validation([{ field: "closesInMinutes", message: `Choose between 10 minutes and ${s.maxHours} hours` }], `Choose between 10 minutes and ${s.maxHours} hours`);
      if (actor.memberships?.some((x) => x.vendorId === input.vendorId)) throw appError(ErrorCodes.OWN_STORE_ORDER, "You can't order from a store you run or work at.", 403, "own_store_order");
      const v = rowsOf<{ id: string; status: string; delivery_enabled: boolean; pickup_enabled: boolean; name: string }>(await m.query(`SELECT id, status, delivery_enabled, pickup_enabled, name FROM vendors WHERE id = $1`, [input.vendorId]))[0];
      if (!v || v.status !== "VERIFIED") throw Errors.notFound("Store");
      if (input.fulfilment === "PICKUP" && !v.pickup_enabled) throw Errors.invalidState(`${v.name} does not offer pickup.`);
      if (input.fulfilment === "DELIVERY") {
        if (!v.delivery_enabled) throw Errors.invalidState(`${v.name} does not deliver.`);
        if (!input.deliveryZoneId) throw Errors.validation([{ field: "deliveryZoneId", message: "Choose the delivery area" }], "Choose the delivery area");
        const z = rowsOf<{ id: string }>(await m.query(`SELECT id FROM delivery_zones WHERE id = $1 AND vendor_id = $2 AND is_active`, [input.deliveryZoneId, v.id]))[0];
        if (!z) throw Errors.invalidState(`${v.name} does not deliver to that area.`);
      }
      // Serialise one person's groups, so the limit holds even when they tap "create" twice at once.
      await m.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [actor.userId]);
      const open = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM group_orders WHERE host_user_id = $1 AND status = 'OPEN' AND closes_at > now()`, [actor.userId]))[0].n;
      if (open >= MAX_OPEN_PER_HOST) throw Errors.invalidState(`You already have ${MAX_OPEN_PER_HOST} open group orders. Place or cancel one first.`);
      let row: { id: string } | undefined;
      for (let i = 0; i < 6 && !row; i++) {
        row = rowsOf<{ id: string }>(await m.query(
          `INSERT INTO group_orders (code, host_user_id, vendor_id, title, fulfilment, delivery_zone_id, closes_at) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7)) ON CONFLICT (code) DO NOTHING RETURNING id`,
          [newCode(), actor.userId, v.id, title, input.fulfilment, input.fulfilment === "DELIVERY" ? input.deliveryZoneId : null, mins]))[0];
      }
      if (!row) throw Errors.invalidState("Could not start the group, please try again");
      await m.query(`INSERT INTO group_order_members (group_id, user_id) VALUES ($1,$2)`, [row.id, actor.userId]);
      return row.id;
    });
    return this.get(actor, id);
  },

  /** Public: what a person sees after opening the invite link, before joining. No meals and no names beyond the host's. */
  async preview(code: string) {
    const db = await getDataSource();
    const g = rowsOf<GroupRow & { vendor_name: string; vendor_slug: string; logo_key: string | null; zone_name: string | null; zone_fee: number | null; host_first: string; host_last: string; people: number }>(await db.query(
      `SELECT g.*, v.name AS vendor_name, v.slug AS vendor_slug, v.logo_key, z.name AS zone_name, z.fee_pesewas AS zone_fee, u.first_name AS host_first, u.last_name AS host_last,
              (SELECT count(*)::int FROM group_order_members WHERE group_id = g.id) AS people
         FROM group_orders g JOIN vendors v ON v.id = g.vendor_id JOIN users u ON u.id = g.host_user_id LEFT JOIN delivery_zones z ON z.id = g.delivery_zone_id WHERE g.code = $1`, [code.trim().toUpperCase()]))[0];
    if (!g) throw notFound();
    const s = await settings();
    const reason = !s.enabled ? "Group orders are switched off right now." : g.status === "PLACED" ? "The host has already placed this order." : g.status === "CANCELLED" ? "The host cancelled this group order."
      : !isOpen(g) ? "This group order has closed." : g.people >= s.maxPeople ? `This group is full (${s.maxPeople} people).` : null;
    return { code: g.code, title: g.title, status: g.status === "OPEN" && !isOpen(g) ? "EXPIRED" : g.status, hostName: shortName(g.host_first, g.host_last),
      vendor: { id: g.vendor_id, name: g.vendor_name, slug: g.vendor_slug, logoUrl: resolveImageUrl(g.logo_key) }, fulfilment: g.fulfilment,
      deliveryZone: g.zone_name ? { name: g.zone_name, feeGhs: pesewasToGhs(g.zone_fee ?? 0) } : null, closesAt: g.closes_at, people: g.people, maxPeople: s.maxPeople, canJoin: reason === null, reason };
  },

  async join(actor: Actor, code: string, meta: RequestMeta) {
    void meta;
    const db = await getDataSource();
    const id = await db.transaction(async (m) => {
      const found = rowsOf<{ id: string }>(await m.query(`SELECT id FROM group_orders WHERE code = $1`, [code.trim().toUpperCase()]))[0];
      if (!found) throw notFound();
      const g = await lockGroup(m, found.id);
      const already = rowsOf<{ x: number }>(await m.query(`SELECT 1 AS x FROM group_order_members WHERE group_id = $1 AND user_id = $2`, [g.id, actor.userId]))[0];
      if (already) return g.id; // joining twice is fine
      const s = await settings(m);
      if (!s.enabled) throw Errors.invalidState("Group orders are switched off right now.");
      if (!isOpen(g)) throw Errors.invalidState(g.status === "PLACED" ? "The host has already placed this order." : g.status === "CANCELLED" ? "The host cancelled this group order." : "This group order has closed.");
      if (actor.memberships?.some((x) => x.vendorId === g.vendor_id)) throw appError(ErrorCodes.OWN_STORE_ORDER, "You can't order from a store you run or work at.", 403, "own_store_order");
      const n = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM group_order_members WHERE group_id = $1`, [g.id]))[0].n;
      if (n >= s.maxPeople) throw Errors.invalidState(`This group is full (${s.maxPeople} people).`);
      await m.query(`INSERT INTO group_order_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [g.id, actor.userId]);
      return g.id;
    });
    return this.get(actor, id);
  },

  async listMine(actor: Actor, q: { page: number; limit: number; skip: number; open?: boolean }) {
    const db = await getDataSource();
    // "Current" = still collecting meals, or placed and waiting for the host to pay. Once paid, expired or cancelled it moves to past.
    const active = `((g.status = 'OPEN' AND g.closes_at > now()) OR (g.status = 'PLACED' AND o.status = 'AWAITING_PAYMENT'))`;
    const w = q.open === undefined ? "" : q.open ? `AND ${active}` : `AND NOT ${active}`;
    const from = `FROM group_orders g JOIN group_order_members mb ON mb.group_id = g.id AND mb.user_id = $1 LEFT JOIN orders o ON o.id = g.order_id`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n ${from} WHERE true ${w}`, [actor.userId]))[0].n;
    const rows = rowsOf<GroupRow & { vendor_name: string; vendor_slug: string; people: number; order_status: string | null; order_payment_status: string | null; order_code: string | null }>(await db.query(
      `SELECT g.*, v.name AS vendor_name, v.slug AS vendor_slug, (SELECT count(*)::int FROM group_order_members WHERE group_id = g.id) AS people,
              o.status AS order_status, o.payment_status AS order_payment_status, o.code AS order_code
         ${from} JOIN vendors v ON v.id = g.vendor_id WHERE true ${w}
        ORDER BY ${active} DESC, g.created_at DESC LIMIT $2 OFFSET $3`, [actor.userId, q.limit, q.skip]));
    return { items: rows.map((g) => ({ id: g.id, code: g.code, title: g.title, status: g.status === "OPEN" && !isOpen(g) ? "EXPIRED" : g.status, isHost: g.host_user_id === actor.userId, vendor: { id: g.vendor_id, name: g.vendor_name, slug: g.vendor_slug },
      fulfilment: g.fulfilment, closesAt: g.closes_at, people: g.people, orderId: g.order_id, createdAt: g.created_at,
      order: g.order_id && g.order_status ? { code: g.order_code, status: g.order_status, paymentStatus: g.order_payment_status } : null,
      awaitingPayment: g.status === "PLACED" && g.order_status === "AWAITING_PAYMENT" })), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async get(actor: Actor, id: string) {
    const db = await getDataSource();
    // Everything in one transaction so the page shows one consistent moment.
    return db.transaction("REPEATABLE READ", async (m) => view(m, await loadForMember(m, id, actor.userId), actor.userId));
  },

  /** Replaces what this person wants (an empty list = "nothing for me", they stay in the group). */
  async setMyItems(actor: Actor, id: string, items: CartLineInput[], meta: RequestMeta) {
    void meta;
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const g = await lockGroup(m, id);
      if (!g) throw notFound();
      await loadForMember(m, id, actor.userId);
      if (!isOpen(g)) throw Errors.invalidState(g.status === "OPEN" || g.status === "EXPIRED" ? "This group order has closed." : g.status === "PLACED" ? "The host has already placed this order." : "The host cancelled this group order.");
      const s = await settings(m);
      if (items.length > MAX_LINES_PER_PERSON) throw Errors.validation([{ field: "items", message: `At most ${MAX_LINES_PER_PERSON} lines each` }], `At most ${MAX_LINES_PER_PERSON} lines each`);
      const qty = items.reduce((t, i) => t + i.quantity, 0);
      if (qty > s.maxQty) throw Errors.validation([{ field: "items", message: `At most ${s.maxQty} plates each` }], `At most ${s.maxQty} plates each`);
      if (items.length) {
        const ids = [...new Set(items.map((i) => i.mealId))];
        const meals = rowsOf<{ id: string; vendor_id: string; is_archived: boolean }>(await m.query(`SELECT id, vendor_id, is_archived FROM meals WHERE id = ANY($1::uuid[])`, [ids]));
        if (meals.length !== ids.length || meals.some((x) => x.is_archived)) throw appError(ErrorCodes.MEAL_UNAVAILABLE, "Some of these meals are no longer on the menu.", 409, "meal_unavailable");
        if (meals.some((x) => x.vendor_id !== g.vendor_id)) throw Errors.validation([{ field: "items", message: "These meals are not from this group's store" }], "These meals are not from this group's store");
        const priced = addOwnStoreProblem(await priceCart(m, { items, fulfilment: g.fulfilment, deliveryZoneId: g.delivery_zone_id }), actor);
        const hard = priced.problems.filter((p) => !LATER.includes(p.code));
        if (hard.length) { const first = hard.find((p) => p.code === "OWN_STORE") ?? hard[0]; throw appError(first.code === "OWN_STORE" ? ErrorCodes.OWN_STORE_ORDER : first.code === "EXTRA_UNAVAILABLE" ? ErrorCodes.EXTRA_UNAVAILABLE : ErrorCodes.MEAL_UNAVAILABLE, first.message, first.code === "OWN_STORE" ? 403 : 409, first.code.toLowerCase(), hard.map((p) => ({ field: p.extraId ?? p.mealId ?? "items", message: p.message }))); }
      }
      await m.query(`DELETE FROM group_order_items WHERE group_id = $1 AND user_id = $2`, [g.id, actor.userId]);
      for (const [i, it] of items.entries()) {
        await m.query(`INSERT INTO group_order_items (group_id, user_id, meal_id, quantity, extras, sort_order) VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
          [g.id, actor.userId, it.mealId, it.quantity, JSON.stringify(it.extras.map((e) => ({ extraId: e.extraId, optionId: e.optionId ?? null, quantity: e.quantity }))), i]);
      }
    });
    return this.get(actor, id);
  },

  async leave(actor: Actor, id: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const g = await lockGroup(m, id);
      if (!g) throw notFound();
      await loadForMember(m, id, actor.userId);
      if (g.host_user_id === actor.userId) throw Errors.invalidState("You started this group. Cancel it instead of leaving.");
      if (g.status !== "OPEN") throw Errors.invalidState("This group order is already finished.");
      await m.query(`DELETE FROM group_order_members WHERE group_id = $1 AND user_id = $2`, [g.id, actor.userId]);
    });
    return { left: true };
  },

  async removeMember(actor: Actor, id: string, userId: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const g = await lockGroup(m, id);
      if (!g || g.host_user_id !== actor.userId) throw notFound();
      if (g.status !== "OPEN") throw Errors.invalidState("This group order is already finished.");
      if (userId === actor.userId) throw Errors.invalidState("You started this group. Cancel it instead.");
      const done = rowsOf<{ user_id: string }>(await m.query(`DELETE FROM group_order_members WHERE group_id = $1 AND user_id = $2 RETURNING user_id`, [g.id, userId]));
      if (!done.length) throw Errors.notFound("Member");
      await notify(m, { type: NotificationType.GROUP_ORDER, userIds: [userId], title: `You were removed from "${g.title}"`, body: "The host removed you from the group order.", url: "/groups", dedupeKey: `group-removed:${g.id}:${userId}`, data: { groupId: g.id } });
    });
    dispatchAfterCommit();
    return this.get(actor, id);
  },

  /** The host places the one order. Items are read, priced and turned into the order in a single locked transaction (see OrderService.create). */
  async place(actor: Actor, id: string, input: Omit<CreateOrderInput, "items" | "fulfilment" | "deliveryZoneId">, meta: RequestMeta) {
    if (input.paymentMode !== "SELF" && input.paymentMode !== "PAY_FOR_ME") throw Errors.validation([{ field: "paymentMode", message: "A group order is paid by you (SELF) or through a Pay for Me link" }], "A group order is paid by you (SELF) or through a Pay for Me link");
    const res = await OrderService.create(actor, { ...input, items: [], fulfilment: "PICKUP" }, meta, { groupId: id });
    return { ...res, group: await this.get(actor, id) };
  },

  async cancel(actor: Actor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const g = await lockGroup(m, id);
      if (!g || g.host_user_id !== actor.userId) throw notFound();
      if (g.status === "CANCELLED") return;
      if (g.status === "PLACED") throw Errors.invalidState("This group order was already placed. Cancel the order itself if you need to.");
      await m.query(`UPDATE group_orders SET status = 'CANCELLED', closed_at = now() WHERE id = $1`, [g.id]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ORDER, action: AuditAction.GROUP_ORDER_CANCELLED, entityType: "group_orders", entityId: g.id, summary: `Group order "${g.title}" cancelled`, meta }, m);
      const others = rowsOf<{ user_id: string }>(await m.query(`SELECT user_id FROM group_order_members WHERE group_id = $1 AND user_id <> $2`, [g.id, actor.userId])).map((r) => r.user_id);
      await notify(m, { type: NotificationType.GROUP_ORDER, userIds: others, title: `"${g.title}" was cancelled`, body: `${actor.firstName} cancelled the group order.`, url: `/groups/${g.id}`, dedupeKey: `group-cancelled:${g.id}`, data: { groupId: g.id } });
    });
    dispatchAfterCommit();
    return this.get(actor, id);
  },

  /** Cron: groups whose time ran out without being placed are closed and everyone is told. Safe to run twice (only OPEN, past-due groups match). */
  async expireDue(limit = 200) {
    const db = await getDataSource();
    const n = await db.transaction(async (m) => {
      const due = rowsOf<{ id: string; title: string; host_user_id: string }>(await m.query(
        `UPDATE group_orders SET status = 'EXPIRED', closed_at = now()
          WHERE id IN (SELECT id FROM group_orders WHERE status = 'OPEN' AND closes_at <= now() ORDER BY closes_at LIMIT $1 FOR UPDATE SKIP LOCKED) AND status = 'OPEN' RETURNING id, title, host_user_id`, [limit]));
      for (const g of due) {
        const all = rowsOf<{ user_id: string }>(await m.query(`SELECT user_id FROM group_order_members WHERE group_id = $1`, [g.id])).map((r) => r.user_id);
        await notify(m, { type: NotificationType.GROUP_ORDER, userIds: all, title: `"${g.title}" closed without an order`, body: "The time to add meals ran out before the host placed the order.", url: `/groups/${g.id}`, dedupeKey: `group-expired:${g.id}`, data: { groupId: g.id } });
      }
      return due.length;
    });
    if (n) dispatchAfterCommit();
    return { expired: n };
  },
};

