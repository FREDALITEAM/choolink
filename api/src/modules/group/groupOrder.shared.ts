import type { EntityManager } from "typeorm";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { rowsOf } from "@/lib/money/money";
import type { CartLineInput } from "@/modules/order/pricing";

/**
 * Pieces of group orders that the order service also needs (kept apart from the group service so the two never import each other).
 * A group is: a host, one store, pickup or delivery to one area, a closing time, and members who each add their own meals.
 */
export interface GroupRow {
  id: string; code: string; host_user_id: string; vendor_id: string; title: string; fulfilment: "PICKUP" | "DELIVERY"; delivery_zone_id: string | null;
  status: "OPEN" | "PLACED" | "CANCELLED" | "EXPIRED"; closes_at: Date; order_id: string | null; created_at: Date; placed_at: Date | null; closed_at: Date | null;
}
export interface MemberRow { user_id: string; joined_at: Date; first_name: string; last_name: string }
export interface ItemRow { id: string; user_id: string; meal_id: string; quantity: number; extras: { extraId: string; optionId?: string | null; quantity: number }[]; meal_name: string; is_archived: boolean; meal_vendor_id: string }

export type Runner = EntityManager | { query: (sql: string, params?: unknown[]) => Promise<unknown> };

/** "Ama Mensah" -> "Ama M." */
export const shortName = (first: string, last: string) => `${first.trim()} ${last.trim() ? last.trim().charAt(0).toUpperCase() + "." : ""}`.trim();

export const lockGroup = async (m: Runner, id: string) => rowsOf<GroupRow>(await m.query(`SELECT * FROM group_orders WHERE id = $1 FOR UPDATE`, [id]))[0];

export async function loadMembers(m: Runner, groupId: string) {
  return rowsOf<MemberRow>(await m.query(
    `SELECT mb.user_id, mb.joined_at, u.first_name, u.last_name FROM group_order_members mb JOIN users u ON u.id = mb.user_id WHERE mb.group_id = $1 ORDER BY mb.joined_at, mb.user_id`, [groupId]));
}

/** Display name per member. Two people who would show the same ("Ama M.") get "(2)" so the store can tell their food apart. */
export function memberLabels(members: Pick<MemberRow, "user_id" | "first_name" | "last_name">[]): Map<string, string> {
  const seen = new Map<string, number>(); const out = new Map<string, string>();
  for (const x of members) {
    const base = shortName(x.first_name, x.last_name); const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    out.set(x.user_id, n === 1 ? base : `${base} (${n})`);
  }
  return out;
}

export async function loadItems(m: Runner, groupId: string) {
  return rowsOf<ItemRow>(await m.query(
    `SELECT i.id, i.user_id, i.meal_id, i.quantity, i.extras, me.name AS meal_name, me.is_archived, me.vendor_id AS meal_vendor_id
       FROM group_order_items i
       JOIN group_order_members mb ON mb.group_id = i.group_id AND mb.user_id = i.user_id
       JOIN meals me ON me.id = i.meal_id
      WHERE i.group_id = $1 ORDER BY mb.joined_at, mb.user_id, i.sort_order, i.id`, [groupId]));
}

/** The cart a group would order right now. Items whose meal left the store's menu are reported, never silently dropped into an order. */
export async function groupCart(m: Runner, g: Pick<GroupRow, "id" | "vendor_id">) {
  const labels = memberLabels(await loadMembers(m, g.id));
  const lines: CartLineInput[] = []; const unavailable: { userName: string; mealName: string }[] = [];
  for (const r of await loadItems(m, g.id)) {
    const userName = labels.get(r.user_id) ?? "Someone";
    if (r.is_archived || r.meal_vendor_id !== g.vendor_id) { unavailable.push({ userName, mealName: r.meal_name }); continue; }
    lines.push({ mealId: r.meal_id, quantity: r.quantity, extras: (r.extras ?? []).map((e) => ({ extraId: e.extraId, optionId: e.optionId ?? null, quantity: e.quantity })), forName: userName, forUserId: r.user_id });
  }
  return { lines, unavailable };
}

/**
 * Called by OrderService.create inside its transaction when the host places the group. Locks the group, so a join, an edit, a cancel or a second
 * "place" can never slip in between reading the items and creating the order.
 */
export async function lockGroupForPlacement(m: EntityManager, groupId: string, hostUserId: string) {
  const g = await lockGroup(m, groupId);
  if (!g || g.host_user_id !== hostUserId) throw Errors.notFound("Group order");
  if (g.status !== "OPEN") throw Errors.invalidState(g.status === "PLACED" ? "This group order was already placed." : "This group order is closed.");
  if (new Date(g.closes_at).getTime() <= Date.now()) throw Errors.invalidState("This group order has closed. Start a new one.");
  const { lines, unavailable } = await groupCart(m, g);
  if (unavailable.length) {
    const u = unavailable[0];
    throw appError(ErrorCodes.MEAL_UNAVAILABLE, `${u.mealName} (for ${u.userName}) is no longer on the menu. Ask them to change it, or remove them from the group.`, 409, "group_item_unavailable",
      unavailable.map((x) => ({ field: "items", message: `${x.userName}: ${x.mealName}` })));
  }
  if (!lines.length) throw Errors.validation([{ field: "items", message: "Nobody has added a meal yet" }], "Nobody has added a meal yet");
  const people = new Set(lines.map((l) => l.forUserId));
  return { id: g.id, code: g.code, title: g.title, fulfilment: g.fulfilment, deliveryZoneId: g.delivery_zone_id, lines, people: people.size };
}

/** Splits the delivery fee between the people who ordered something, to the pesewa: the shares always add up to exactly the fee (earlier members take the odd pesewas). */
export function splitShares(parts: { userId: string; itemsPesewas: number }[], deliveryFee: number) {
  const eating = parts.filter((p) => p.itemsPesewas > 0).length;
  const base = eating ? Math.floor(deliveryFee / eating) : 0; let extra = eating ? deliveryFee - base * eating : 0;
  return parts.map((p) => {
    let delivery = 0;
    if (p.itemsPesewas > 0) { delivery = base + (extra > 0 ? 1 : 0); if (extra > 0) extra -= 1; }
    return { userId: p.userId, itemsPesewas: p.itemsPesewas, deliveryPesewas: delivery, totalPesewas: p.itemsPesewas + delivery };
  });
}
