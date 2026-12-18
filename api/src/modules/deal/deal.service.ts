import { randomUUID } from "node:crypto";
import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Vendor deals: a temporary lower price on meals to fill a slow day. The vendor carries the whole discount; ChooLink pays none of it, and
 * an order just records the price it was sold at. One deal per meal at a time. A deal is not edited: stop it and start a new one.
 * "On right now" is decided in one place, the `live_meal_deals` view, shared with pricing and every list.
 */
export interface DealInput {
  mealIds?: string[]; allMeals?: boolean;
  dealPricePesewas?: number; percentOff?: number;
  startsAt?: Date; endsAt: Date;
  /** ISO weekdays, 1 = Monday ... 7 = Sunday. Empty/omitted = every day. */
  days?: number[];
  /** "HH:MM" Ghana time; both or neither. */
  dailyFrom?: string | null; dailyTo?: string | null;
  maxPortions?: number | null;
}

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const DAY_BITS = (days: number[]) => days.reduce((m, d) => m | (1 << (d - 1)), 0);
const daysOf = (mask: number) => [1, 2, 3, 4, 5, 6, 7].filter((d) => (mask & (1 << (d - 1))) !== 0);

/** Percent-off price for a meal, kept inside the admin's min/max. Rounded to 10 pesewas for tidy prices (else to the pesewa); null when no valid price exists. */
function percentPrice(regular: number, pct: number, min: number, max: number): number | null {
  const raw = (regular * (100 - pct)) / 100;
  for (const cand of [Math.round(raw / 10) * 10, Math.round(raw)]) {
    if (cand > 0 && cand < regular && (regular - cand) * 100 >= min * regular && (regular - cand) * 100 <= max * regular) return cand;
  }
  return null;
}

const STATE_SQL = `CASE
  WHEN d.status = 'STOPPED' THEN 'STOPPED'
  WHEN d.ends_at <= now() THEN 'ENDED'
  WHEN d.max_portions IS NOT NULL AND d.portions_used >= d.max_portions THEN 'SOLD_OUT'
  WHEN d.starts_at > now() THEN 'SCHEDULED'
  WHEN EXISTS (SELECT 1 FROM live_meal_deals l WHERE l.id = d.id) THEN 'LIVE'
  ELSE 'WAITING' END`;

interface DealRow {
  id: string; group_id: string; meal_id: string; meal_name: string; deal_price_pesewas: number; regular_price_pesewas: number; meal_price_pesewas: number;
  starts_at: Date; ends_at: Date; days_mask: number; daily_from: string | null; daily_to: string | null; max_portions: number | null; portions_used: number; status: string; state: string; created_at: Date;
}
const dealDto = (r: DealRow) => ({
  id: r.id, groupId: r.group_id, mealId: r.meal_id, mealName: r.meal_name,
  dealPriceGhs: pesewasToGhs(r.deal_price_pesewas), regularPriceGhs: pesewasToGhs(r.meal_price_pesewas),
  percentOff: Math.round(((r.meal_price_pesewas - r.deal_price_pesewas) / r.meal_price_pesewas) * 100),
  startsAt: r.starts_at, endsAt: r.ends_at, days: daysOf(r.days_mask), dailyFrom: hhmm(r.daily_from), dailyTo: hhmm(r.daily_to),
  maxPortions: r.max_portions, portionsSold: r.portions_used, portionsLeft: r.max_portions === null ? null : r.max_portions - r.portions_used,
  state: r.state, createdAt: r.created_at,
});

export const DealService = {
  async create(actor: VendorActor, input: DealInput, meta: RequestMeta) {
    if ((await PlatformSettingService.value("deals.enabled")) !== true) throw Errors.invalidState("Deals are switched off at the moment");
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const minPct = Number(await PlatformSettingService.value("deals.min_discount_percent"));
    const maxPct = Number(await PlatformSettingService.value("deals.max_discount_percent"));
    const maxDays = Number(await PlatformSettingService.value("deals.max_days"));
    const bad = (field: string, message: string) => Errors.validation([{ field, message }], message);

    const hasList = !!input.mealIds?.length;
    if (hasList === !!input.allMeals) throw bad("mealIds", "Choose meals (mealIds) or all meals (allMeals), not both and not neither");
    if ((input.dealPricePesewas === undefined) === (input.percentOff === undefined)) throw bad("percentOff", "Give either a deal price (dealPriceGhs) or a percentage off (percentOff)");
    if (input.dealPricePesewas !== undefined && (!hasList || input.mealIds!.length !== 1)) throw bad("dealPriceGhs", "A fixed deal price works for one meal. For several meals or the whole store, use percentOff");
    if (input.percentOff !== undefined && (input.percentOff < minPct || input.percentOff > maxPct)) throw bad("percentOff", `A deal must take off between ${minPct}% and ${maxPct}%`);
    const startsAt = input.startsAt ?? new Date();
    if (input.endsAt <= new Date()) throw bad("endsAt", "endsAt is already in the past");
    if (input.endsAt <= startsAt) throw bad("endsAt", "endsAt must be after the start");
    if (input.endsAt.getTime() - startsAt.getTime() > maxDays * 86_400_000) throw bad("endsAt", `A deal can run for at most ${maxDays} days`);
    const days = input.days?.length ? [...new Set(input.days)] : [1, 2, 3, 4, 5, 6, 7];
    if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw bad("days", "days must be numbers from 1 (Monday) to 7 (Sunday)");
    const from = input.dailyFrom ?? null, to = input.dailyTo ?? null;
    if ((from === null) !== (to === null)) throw bad("dailyFrom", "Give both dailyFrom and dailyTo, or neither");
    if (from !== null && to !== null && !(from < to)) throw bad("dailyTo", "dailyTo must be later than dailyFrom (same day)");
    if (input.maxPortions !== undefined && input.maxPortions !== null && (!Number.isInteger(input.maxPortions) || input.maxPortions < 1 || input.maxPortions > 100000)) throw bad("maxPortions", "maxPortions must be a whole number from 1");

    const groupId = randomUUID();
    const result = await db.transaction(async (m) => {
      const meals = rowsOf<{ id: string; name: string; price_pesewas: number }>(await m.query(
        input.allMeals
          ? `SELECT id, name, price_pesewas FROM meals WHERE vendor_id = $1 AND NOT is_archived ORDER BY name FOR UPDATE`
          : `SELECT id, name, price_pesewas FROM meals WHERE vendor_id = $1 AND NOT is_archived AND id = ANY($2::uuid[]) ORDER BY name FOR UPDATE`,
        input.allMeals ? [vendorId] : [vendorId, [...new Set(input.mealIds)]]));
      if (!input.allMeals && meals.length !== new Set(input.mealIds).size) throw Errors.notFound("Meal");
      if (meals.length === 0) throw Errors.invalidState("There are no meals to put on a deal");
      // A finished deal (ended, or sold out) must not block a new one.
      await m.query(`UPDATE meal_deals SET status = 'STOPPED', stopped_at = now() WHERE meal_id = ANY($1::uuid[]) AND status = 'ACTIVE' AND (ends_at <= now() OR (max_portions IS NOT NULL AND portions_used >= max_portions))`, [meals.map((x) => x.id)]);
      const busy = new Set(rowsOf<{ meal_id: string }>(await m.query(`SELECT meal_id FROM meal_deals WHERE meal_id = ANY($1::uuid[]) AND status = 'ACTIVE'`, [meals.map((x) => x.id)])).map((r) => r.meal_id));
      const created: string[] = []; const skipped: { mealId: string; mealName: string; reason: string; message: string }[] = [];
      for (const meal of meals) {
        if (busy.has(meal.id)) { skipped.push({ mealId: meal.id, mealName: meal.name, reason: "ALREADY_HAS_DEAL", message: `${meal.name} already has a deal. Stop it first to start a new one.` }); continue; }
        let price: number | null;
        if (input.dealPricePesewas !== undefined) {
          price = input.dealPricePesewas;
          const pctx = ((meal.price_pesewas - price) * 100) / meal.price_pesewas;
          if (price <= 0 || price >= meal.price_pesewas) throw bad("dealPriceGhs", `The deal price must be lower than the normal price of GH₵${pesewasToGhs(meal.price_pesewas)}`);
          if (pctx < minPct) throw bad("dealPriceGhs", `A deal must take off at least ${minPct}% (GH₵${pesewasToGhs(Math.floor(meal.price_pesewas * (100 - minPct) / 100))} or less for this meal)`);
          if (pctx > maxPct) throw bad("dealPriceGhs", `A deal can take off at most ${maxPct}%`);
        } else {
          price = percentPrice(meal.price_pesewas, input.percentOff!, minPct, maxPct);
          if (price === null) { skipped.push({ mealId: meal.id, mealName: meal.name, reason: "PRICE_TOO_LOW", message: `${meal.name} is too cheap for a ${input.percentOff}% deal.` }); continue; }
        }
        const row = rowsOf<{ id: string }>(await m.query(
          `INSERT INTO meal_deals (vendor_id, meal_id, group_id, deal_price_pesewas, regular_price_pesewas, starts_at, ends_at, days_mask, daily_from, daily_to, max_portions, created_by_user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [vendorId, meal.id, groupId, price, meal.price_pesewas, startsAt, input.endsAt, DAY_BITS(days), from, to, input.maxPortions ?? null, actor.userId]))[0];
        created.push(row.id);
      }
      if (created.length === 0) throw Errors.invalidState(skipped.map((s) => s.message).join(" "));
      await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.MENU, action: AuditAction.DEAL_CREATED, entityType: "meal_deals", entityId: created[0],
        summary: `Deal on ${created.length} meal${created.length === 1 ? "" : "s"}`, newValues: { groupId, meals: created.length, percentOff: input.percentOff ?? null, endsAt: input.endsAt, maxPortions: input.maxPortions ?? null }, meta }, m);
      return { created, skipped };
    });
    const items = await this.listByIds(vendorId, result.created);
    return { groupId, created: items, skipped: result.skipped };
  },

  async listByIds(vendorId: string, ids: string[]) {
    const db = await getDataSource();
    const rows = rowsOf<DealRow>(await db.query(
      `SELECT d.*, m.name AS meal_name, m.price_pesewas AS meal_price_pesewas, ${STATE_SQL} AS state FROM meal_deals d JOIN meals m ON m.id = d.meal_id
        WHERE d.vendor_id = $1 AND d.id = ANY($2::uuid[]) ORDER BY m.name`, [vendorId, ids]));
    return rows.map(dealDto);
  },

  /** `current` = still to come or running (not stopped, not ended, not sold out); `past` = the rest. */
  async list(actor: VendorActor, q: { scope: "current" | "past" | "all"; page: number; limit: number; skip: number }) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const cur = `d.status = 'ACTIVE' AND d.ends_at > now() AND (d.max_portions IS NULL OR d.portions_used < d.max_portions)`;
    const where = q.scope === "current" ? `AND ${cur}` : q.scope === "past" ? `AND NOT (${cur})` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM meal_deals d WHERE d.vendor_id = $1 ${where}`, [vendorId]))[0].n;
    const rows = rowsOf<DealRow>(await db.query(
      `SELECT d.*, m.name AS meal_name, m.price_pesewas AS meal_price_pesewas, ${STATE_SQL} AS state FROM meal_deals d JOIN meals m ON m.id = d.meal_id
        WHERE d.vendor_id = $1 ${where} ORDER BY d.created_at DESC, m.name LIMIT $2 OFFSET $3`, [vendorId, q.limit, q.skip]));
    const enabled = (await PlatformSettingService.value("deals.enabled")) === true;
    return { items: rows.map(dealDto), enabled, meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  /** Stops deals now. Orders already placed keep the price they were placed at. */
  async stop(actor: VendorActor, sel: { dealIds?: string[]; groupId?: string; all?: boolean }, meta: RequestMeta) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    if ([!!sel.dealIds?.length, !!sel.groupId, !!sel.all].filter(Boolean).length !== 1) throw Errors.validation([{ field: "dealIds", message: "Send dealIds, groupId or all: true (one of them)" }], "Send dealIds, groupId or all: true (one of them)");
    const stopped = rowsOf<{ id: string }>(await db.query(
      `UPDATE meal_deals SET status = 'STOPPED', stopped_at = now()
        WHERE vendor_id = $1 AND status = 'ACTIVE' AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR group_id = $3::uuid) RETURNING id`,
      [vendorId, sel.dealIds?.length ? sel.dealIds : null, sel.groupId ?? null]));
    if (stopped.length) await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.MENU, action: AuditAction.DEAL_STOPPED, entityType: "meal_deals", entityId: stopped[0].id,
      summary: `Stopped ${stopped.length} deal${stopped.length === 1 ? "" : "s"}`, meta });
    return { stopped: stopped.length };
  },
};
