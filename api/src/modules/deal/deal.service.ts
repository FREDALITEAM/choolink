import { randomUUID } from "node:crypto";
import { getDataSource } from "@/database/data-source";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Vendor deals: a temporary lower price on meals to fill a slow day. The vendor carries the whole discount; ChooLink pays none of it, and
 * an order just records the price it was sold at. A deal is a NAMED container (`deal_groups`) with one row per meal (`meal_deals`).
 * Two deals may share a meal only if they can never be on at the same moment (dates, weekdays, hours): checked under the meal locks.
 * Discounts never add up (the view returns the lowest single price). Deals are stopped, never deleted; a finished deal is repeated with "Run again".
 * "On right now" is decided in one place, the `live_meal_deals` view, shared with pricing and every list.
 */
export interface DealInput {
  name?: string | null;
  mealIds?: string[]; allMeals?: boolean;
  dealPricePesewas?: number; percentOff?: number;
  startsAt?: Date; endsAt: Date;
  /** ISO weekdays, 1 = Monday ... 7 = Sunday. Empty/omitted = every day. */
  days?: number[];
  /** "HH:MM" Ghana time; both or neither. */
  dailyFrom?: string | null; dailyTo?: string | null;
  /** Per meal: "the first N portions of each meal". */
  maxPortions?: number | null;
  rerunOf?: string;
}
export interface DealPatch {
  name?: string; startsAt?: Date; endsAt?: Date; days?: number[]; dailyFrom?: string | null; dailyTo?: string | null; maxPortions?: number | null;
  percentOff?: number; dealPricePesewas?: number; addMealIds?: string[];
}

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const DAY_BITS = (days: number[]) => days.reduce((m, d) => m | (1 << (d - 1)), 0);
const daysOf = (mask: number) => [1, 2, 3, 4, 5, 6, 7].filter((d) => (mask & (1 << (d - 1))) !== 0);
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const bad = (field: string, message: string) => Errors.validation([{ field, message }], message);
const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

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
/** Which state wins when a deal's meals are in different states. */
const STATE_RANK = ["LIVE", "WAITING", "SCHEDULED", "SOLD_OUT", "ENDED", "STOPPED"];

interface ItemRow {
  id: string; group_id: string; meal_id: string; meal_name: string; deal_price_pesewas: number; regular_price_pesewas: number; meal_price_pesewas: number;
  starts_at: Date; ends_at: Date; days_mask: number; daily_from: string | null; daily_to: string | null; max_portions: number | null; portions_used: number; status: string; state: string; created_at: Date;
}
interface GroupRow {
  id: string; vendor_id: string; name: string; percent_off: number | null; fixed_price_pesewas: number | null; all_meals: boolean; starts_at: Date; ends_at: Date;
  days_mask: number; daily_from: string | null; daily_to: string | null; max_portions: number | null; rerun_of: string | null; created_at: Date; updated_at: Date;
}
type Runner = { query: (sql: string, params?: unknown[]) => Promise<unknown> };

const itemDto = (r: ItemRow) => ({
  id: r.id, groupId: r.group_id, mealId: r.meal_id, mealName: r.meal_name,
  dealPriceGhs: pesewasToGhs(r.deal_price_pesewas), regularPriceGhs: pesewasToGhs(r.meal_price_pesewas),
  percentOff: Math.round(((r.meal_price_pesewas - r.deal_price_pesewas) / r.meal_price_pesewas) * 100),
  startsAt: r.starts_at, endsAt: r.ends_at, days: daysOf(r.days_mask), dailyFrom: hhmm(r.daily_from), dailyTo: hhmm(r.daily_to),
  maxPortions: r.max_portions, portionsSold: r.portions_used, portionsLeft: r.max_portions === null ? null : r.max_portions - r.portions_used,
  state: r.state, createdAt: r.created_at,
});
const isEditable = (r: ItemRow) => r.status === "ACTIVE" && new Date(r.ends_at).getTime() > Date.now();

function groupDto(g: GroupRow, items: ItemRow[], detail: boolean) {
  const states = items.map((i) => i.state);
  const state = STATE_RANK.find((s) => states.includes(s)) ?? "STOPPED";
  const canEdit = items.some(isEditable);
  const names = [...new Set(items.map((i) => i.meal_name))];
  return {
    id: g.id, name: g.name, state,
    discount: { percentOff: g.percent_off, dealPriceGhs: g.fixed_price_pesewas === null ? null : pesewasToGhs(g.fixed_price_pesewas), allMeals: g.all_meals },
    startsAt: g.starts_at, endsAt: g.ends_at, days: daysOf(g.days_mask), dailyFrom: hhmm(g.daily_from), dailyTo: hhmm(g.daily_to), maxPortionsPerMeal: g.max_portions,
    mealCount: names.length, activeMealCount: items.filter(isEditable).length, portionsSold: items.reduce((t, i) => t + i.portions_used, 0),
    previewMeals: names.slice(0, 3), rerunOf: g.rerun_of, createdAt: g.created_at,
    canEdit, canRerun: !canEdit || state === "SOLD_OUT",
    ...(detail ? { meals: items.map(itemDto) } : {}),
  };
}

const ITEM_SELECT = `SELECT d.*, m.name AS meal_name, m.price_pesewas AS meal_price_pesewas, ${STATE_SQL} AS state FROM meal_deals d JOIN meals m ON m.id = d.meal_id`;

/** A finished deal (ended, or sold out) on these meals must not block a new one, so it is closed first. Deals of `exceptGroupId` are left alone. */
async function retireFinished(m: Runner, mealIds: string[], exceptGroupId: string | null) {
  await m.query(`UPDATE meal_deals SET status = 'STOPPED', stopped_at = now() WHERE meal_id = ANY($1::uuid[]) AND status = 'ACTIVE' AND ($2::uuid IS NULL OR group_id <> $2::uuid)
                    AND (ends_at <= now() OR (max_portions IS NOT NULL AND portions_used >= max_portions))`, [mealIds, exceptGroupId]);
}

interface Sched { startsAt: Date; endsAt: Date; mask: number; from: string | null; to: string | null }
/** Meals that already have another deal which could be on at the same moment as this schedule (dates, weekdays and hours all overlap). */
async function clashes(m: Runner, mealIds: string[], sc: Sched, excludeItemIds: string[]) {
  const rows = rowsOf<{ meal_id: string; meal_name: string; group_name: string }>(await m.query(
    `SELECT d.meal_id, me.name AS meal_name, g.name AS group_name FROM meal_deals d JOIN deal_groups g ON g.id = d.group_id JOIN meals me ON me.id = d.meal_id
      WHERE d.meal_id = ANY($1::uuid[]) AND d.status = 'ACTIVE' AND d.ends_at > now() AND NOT (d.id = ANY($7::uuid[]))
        AND d.starts_at < $3 AND $2 < d.ends_at AND (d.days_mask & $4) <> 0
        AND COALESCE(d.daily_from, TIME '00:00') < COALESCE($6::time, TIME '24:00') AND COALESCE($5::time, TIME '00:00') < COALESCE(d.daily_to, TIME '24:00')`,
    [mealIds, sc.startsAt, sc.endsAt, sc.mask, sc.from, sc.to, excludeItemIds]));
  return new Map(rows.map((r) => [r.meal_id, { mealName: r.meal_name, groupName: r.group_name }]));
}
const clashMessage = (c: { mealName: string; groupName: string }) => `${c.mealName} is already in "${c.groupName}" at the same days and hours. Change the dates, days or hours, or stop that deal first.`;

async function dealSettings() {
  return {
    minPct: Number(await PlatformSettingService.value("deals.min_discount_percent")), maxPct: Number(await PlatformSettingService.value("deals.max_discount_percent")),
    maxDays: Number(await PlatformSettingService.value("deals.max_days")),
  };
}
async function assertOn() { if ((await PlatformSettingService.value("deals.enabled")) !== true) throw Errors.invalidState("Deals are switched off at the moment"); }

/** Checks a deal's schedule (shared by start, edit and run again). Returns the cleaned values. */
function checkSchedule(x: { startsAt: Date; endsAt: Date; days?: number[]; dailyFrom?: string | null; dailyTo?: string | null; maxPortions?: number | null }, maxDays: number) {
  if (x.endsAt <= new Date()) throw bad("endsAt", "endsAt is already in the past");
  if (x.endsAt <= x.startsAt) throw bad("endsAt", "endsAt must be after the start");
  if (x.endsAt.getTime() - x.startsAt.getTime() > maxDays * 86_400_000) throw bad("endsAt", `A deal can run for at most ${maxDays} days`);
  const days = x.days?.length ? [...new Set(x.days)] : ALL_DAYS;
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw bad("days", "days must be numbers from 1 (Monday) to 7 (Sunday)");
  const from = x.dailyFrom ?? null, to = x.dailyTo ?? null;
  if ((from === null) !== (to === null)) throw bad("dailyFrom", "Give both dailyFrom and dailyTo, or neither");
  if (from !== null && to !== null && !(from < to)) throw bad("dailyTo", "dailyTo must be later than dailyFrom (same day)");
  if (x.maxPortions !== undefined && x.maxPortions !== null && (!Number.isInteger(x.maxPortions) || x.maxPortions < 1 || x.maxPortions > 100000)) throw bad("maxPortions", "maxPortions must be a whole number from 1");
  return { days, mask: DAY_BITS(days), from, to, maxPortions: x.maxPortions ?? null };
}
function checkName(name: string | null | undefined) {
  if (name === undefined || name === null) return null;
  const n = cleanName(name);
  if (n.length < 2 || n.length > 60) throw bad("name", "Give the deal a name of 2 to 60 characters");
  return n;
}
const autoName = (mealNames: string[], all: boolean) => all ? "Deal on all meals" : mealNames.length === 1 ? `${mealNames[0].slice(0, 54)} deal` : `Deal on ${mealNames.length} meals`;

async function loadGroup(m: Runner, vendorId: string, id: string, lock = false) {
  const g = rowsOf<GroupRow>(await m.query(`SELECT * FROM deal_groups WHERE id = $1 AND vendor_id = $2 ${lock ? "FOR UPDATE" : ""}`, [id, vendorId]))[0];
  if (!g) throw Errors.notFound("Deal");
  return g;
}
const loadItems = async (m: Runner, groupIds: string[]) => rowsOf<ItemRow>(await m.query(`${ITEM_SELECT} WHERE d.group_id = ANY($1::uuid[]) ORDER BY m.name, d.id`, [groupIds]));

export const DealService = {
  /** Starts a deal. Meals that cannot take it are skipped with a reason (the rest go ahead); if every meal is skipped it is an error. */
  async create(actor: VendorActor, input: DealInput, meta: RequestMeta) {
    await assertOn();
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const { minPct, maxPct, maxDays } = await dealSettings();
    const hasList = !!input.mealIds?.length;
    if (hasList === !!input.allMeals) throw bad("mealIds", "Choose meals (mealIds) or all meals (allMeals), not both and not neither");
    if ((input.dealPricePesewas === undefined) === (input.percentOff === undefined)) throw bad("percentOff", "Give either a deal price (dealPriceGhs) or a percentage off (percentOff)");
    if (input.dealPricePesewas !== undefined && (!hasList || input.mealIds!.length !== 1)) throw bad("dealPriceGhs", "A fixed deal price works for one meal. For several meals or the whole store, use percentOff");
    if (input.percentOff !== undefined && (input.percentOff < minPct || input.percentOff > maxPct)) throw bad("percentOff", `A deal must take off between ${minPct}% and ${maxPct}%`);
    const startsAt = input.startsAt ?? new Date();
    const sc = checkSchedule({ startsAt, endsAt: input.endsAt, days: input.days, dailyFrom: input.dailyFrom, dailyTo: input.dailyTo, maxPortions: input.maxPortions }, maxDays);
    const givenName = checkName(input.name);

    const groupId = randomUUID();
    const result = await db.transaction(async (m) => {
      // Meals are locked in id order (the same order orders use), so a deal and an order can never wait on each other.
      const meals = rowsOf<{ id: string; name: string; price_pesewas: number }>(await m.query(
        input.allMeals
          ? `SELECT id, name, price_pesewas FROM meals WHERE vendor_id = $1 AND NOT is_archived ORDER BY id FOR UPDATE`
          : `SELECT id, name, price_pesewas FROM meals WHERE vendor_id = $1 AND NOT is_archived AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        input.allMeals ? [vendorId] : [vendorId, [...new Set(input.mealIds)]]));
      if (!input.allMeals && meals.length !== new Set(input.mealIds).size) throw Errors.notFound("Meal");
      if (meals.length === 0) throw Errors.invalidState("There are no meals to put on a deal");
      await retireFinished(m, meals.map((x) => x.id), null);
      const clash = await clashes(m, meals.map((x) => x.id), { startsAt, endsAt: input.endsAt, mask: sc.mask, from: sc.from, to: sc.to }, []);
      await m.query(
        `INSERT INTO deal_groups (id, vendor_id, name, percent_off, fixed_price_pesewas, all_meals, starts_at, ends_at, days_mask, daily_from, daily_to, max_portions, rerun_of, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [groupId, vendorId, givenName ?? autoName(meals.map((x) => x.name), !!input.allMeals), input.percentOff ?? null, input.dealPricePesewas ?? null, !!input.allMeals, startsAt, input.endsAt, sc.mask, sc.from, sc.to, sc.maxPortions, input.rerunOf ?? null, actor.userId]);
      const created: string[] = []; const createdNames: string[] = []; const skipped: { mealId: string; mealName: string; reason: string; message: string }[] = [];
      for (const meal of meals) {
        const c = clash.get(meal.id);
        if (c) { skipped.push({ mealId: meal.id, mealName: meal.name, reason: "OVERLAPS_DEAL", message: clashMessage(c) }); continue; }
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
        created.push(await insertItem(m, vendorId, groupId, meal.id, price, meal.price_pesewas, { startsAt, endsAt: input.endsAt, mask: sc.mask, from: sc.from, to: sc.to, maxPortions: sc.maxPortions }, actor.userId));
        createdNames.push(meal.name);
      }
      if (created.length === 0) throw Errors.invalidState(skipped.map((s) => s.message).join(" "));
      if (!givenName) await m.query(`UPDATE deal_groups SET name = $2 WHERE id = $1`, [groupId, autoName(createdNames, !!input.allMeals)]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.MENU, action: AuditAction.DEAL_CREATED, entityType: "deal_groups", entityId: groupId,
        summary: `Deal on ${created.length} meal${created.length === 1 ? "" : "s"}`, newValues: { groupId, meals: created.length, percentOff: input.percentOff ?? null, endsAt: input.endsAt, maxPortions: input.maxPortions ?? null, rerunOf: input.rerunOf ?? null }, meta }, m);
      return { created, skipped };
    });
    const deal = await this.get(actor, groupId);
    return { groupId, deal, created: deal.meals.filter((x) => result.created.includes(x.id)), skipped: result.skipped };
  },

  async get(actor: VendorActor, groupId: string) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const g = await loadGroup(db, vendorId, groupId);
    return groupDto(g, await loadItems(db, [g.id]), true) as ReturnType<typeof groupDto> & { meals: ReturnType<typeof itemDto>[] };
  },

  /** `current` = still to come or running (not stopped, not ended, not sold out); `past` = the rest. One row per DEAL; open one for its meals. */
  async list(actor: VendorActor, q: { scope: "current" | "past" | "all"; page: number; limit: number; skip: number }) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const cur = `COALESCE((SELECT bool_or(d.status = 'ACTIVE' AND d.ends_at > now() AND (d.max_portions IS NULL OR d.portions_used < d.max_portions)) FROM meal_deals d WHERE d.group_id = g.id), false)`;
    const where = q.scope === "current" ? `AND ${cur}` : q.scope === "past" ? `AND NOT ${cur}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM deal_groups g WHERE g.vendor_id = $1 ${where}`, [vendorId]))[0].n;
    const groups = rowsOf<GroupRow>(await db.query(`SELECT g.* FROM deal_groups g WHERE g.vendor_id = $1 ${where} ORDER BY g.created_at DESC, g.id LIMIT $2 OFFSET $3`, [vendorId, q.limit, q.skip]));
    const items = groups.length ? await loadItems(db, groups.map((g) => g.id)) : [];
    const enabled = (await PlatformSettingService.value("deals.enabled")) === true;
    return { items: groups.map((g) => groupDto(g, items.filter((i) => i.group_id === g.id), false)), enabled, meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  /**
   * Edits a deal. Not started yet: anything. Running: name, end time, days, hours, portion limit (never below what is sold), more meals, and a
   * DEEPER discount only (a running price may go down, never up: customers have seen it). Finished or stopped deals are not edited: Run again.
   * The change is all-or-nothing and goes through the same checks as starting a deal, including the overlap check.
   */
  async edit(actor: VendorActor, groupId: string, patch: DealPatch, meta: RequestMeta) {
    await assertOn();
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const { minPct, maxPct, maxDays } = await dealSettings();
    if (patch.percentOff !== undefined && patch.dealPricePesewas !== undefined) throw bad("percentOff", "Give either a deal price (dealPriceGhs) or a percentage off (percentOff), not both");
    if (patch.percentOff !== undefined && (patch.percentOff < minPct || patch.percentOff > maxPct)) throw bad("percentOff", `A deal must take off between ${minPct}% and ${maxPct}%`);
    const newName = patch.name !== undefined ? checkName(patch.name) : undefined;
    if (Object.values(patch).every((v) => v === undefined)) throw bad("name", "Nothing to change");

    await db.transaction(async (m) => {
      const g0 = await loadGroup(m, vendorId, groupId);
      const peek = await loadItems(m, [g0.id]);
      const mealIds = [...new Set([...peek.filter(isEditable).map((i) => i.meal_id), ...(patch.addMealIds ?? [])])].sort();
      if (!peek.some(isEditable)) throw Errors.invalidState("This deal has finished. Use Run again to start it again.");
      // Meals first (id order), then the deal's rows: the same order orders use.
      const meals = rowsOf<{ id: string; name: string; price_pesewas: number; is_archived: boolean; vendor_id: string }>(await m.query(`SELECT id, name, price_pesewas, is_archived, vendor_id FROM meals WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [mealIds]));
      const mealOf = new Map(meals.map((x) => [x.id, x]));
      const g = await loadGroup(m, vendorId, groupId, true);
      await m.query(`SELECT id FROM meal_deals WHERE group_id = $1 ORDER BY id FOR UPDATE`, [g.id]);
      const items = await loadItems(m, [g.id]);
      const editable = items.filter(isEditable);
      if (!editable.length) throw Errors.invalidState("This deal has finished. Use Run again to start it again.");
      const started = editable.some((i) => new Date(i.starts_at).getTime() <= Date.now());

      if (patch.startsAt !== undefined && started) throw bad("startsAt", "This deal has already started, so its start can't change");
      const startsAt = patch.startsAt ?? g.starts_at, endsAt = patch.endsAt ?? g.ends_at;
      const days = patch.days !== undefined ? (patch.days.length ? patch.days : ALL_DAYS) : daysOf(g.days_mask);
      const hoursGiven = patch.dailyFrom !== undefined || patch.dailyTo !== undefined;
      const from = hoursGiven ? patch.dailyFrom ?? null : hhmm(g.daily_from), to = hoursGiven ? patch.dailyTo ?? null : hhmm(g.daily_to);
      const cap = patch.maxPortions !== undefined ? patch.maxPortions : g.max_portions;
      const sc = checkSchedule({ startsAt, endsAt, days, dailyFrom: from, dailyTo: to, maxPortions: cap }, maxDays);

      // The portion limit can't go below what is already sold.
      if (cap !== null) for (const i of editable) if (i.portions_used > cap) throw bad("maxPortions", `${i.meal_name} has already sold ${i.portions_used} at the deal price, so the limit can't be lower than ${i.portions_used}`);

      // Discount
      let percent = g.percent_off, fixed = g.fixed_price_pesewas;
      const newPrice = new Map<string, number>();
      if (patch.percentOff !== undefined || patch.dealPricePesewas !== undefined) {
        if (patch.dealPricePesewas !== undefined && editable.length + (patch.addMealIds?.length ?? 0) !== 1) throw bad("dealPriceGhs", "A fixed deal price works for one meal. For several meals, use percentOff");
        for (const i of editable) {
          const meal = mealOf.get(i.meal_id)!;
          let price: number | null;
          if (patch.dealPricePesewas !== undefined) {
            price = patch.dealPricePesewas;
            const pctx = ((meal.price_pesewas - price) * 100) / meal.price_pesewas;
            if (price <= 0 || price >= meal.price_pesewas) throw bad("dealPriceGhs", `The deal price must be lower than the normal price of GH₵${pesewasToGhs(meal.price_pesewas)}`);
            if (pctx < minPct || pctx > maxPct) throw bad("dealPriceGhs", `A deal must take off between ${minPct}% and ${maxPct}%`);
          } else {
            price = percentPrice(meal.price_pesewas, patch.percentOff!, minPct, maxPct);
            if (price === null) throw bad("percentOff", `${meal.name} is too cheap for a ${patch.percentOff}% deal.`);
          }
          if (new Date(i.starts_at).getTime() <= Date.now() && price > i.deal_price_pesewas) throw bad("percentOff", `${meal.name} is already on sale at GH₵${pesewasToGhs(i.deal_price_pesewas)}. A running deal can only get cheaper. To raise the price, stop it and run it again.`);
          newPrice.set(i.id, price);
        }
        if (patch.percentOff !== undefined) { percent = patch.percentOff; fixed = null; } else { fixed = patch.dealPricePesewas!; percent = null; }
      }

      // Meals added to the deal
      const add = [...new Set(patch.addMealIds ?? [])].filter((id) => !editable.some((i) => i.meal_id === id));
      for (const id of add) { const ml = mealOf.get(id); if (!ml || ml.is_archived || ml.vendor_id !== vendorId) throw Errors.notFound("Meal"); }
      if (add.length && fixed !== null) throw bad("addMealIds", "This deal has a fixed price for one meal. Change it to a percentage to add more meals");
      if (add.length && percent === null) throw bad("addMealIds", "Choose a percentage off to add meals");

      // The overlap check, for every meal this deal will cover, against every OTHER deal.
      await retireFinished(m, mealIds, g.id);
      const scheduleChanged = [patch.startsAt, patch.endsAt, patch.days, patch.dailyFrom, patch.dailyTo].some((v) => v !== undefined);
      const toCheck = scheduleChanged ? [...editable.map((i) => i.meal_id), ...add] : add;
      if (toCheck.length) {
        const clash = await clashes(m, toCheck, { startsAt, endsAt, mask: sc.mask, from: sc.from, to: sc.to }, editable.map((i) => i.id));
        for (const id of toCheck) { const c = clash.get(id); if (c) throw appError(ErrorCodes.INVALID_STATE, clashMessage(c), 409, "deal_overlap"); }
      }

      for (const i of editable) {
        await m.query(
          `UPDATE meal_deals SET starts_at = $2, ends_at = $3, days_mask = $4, daily_from = $5, daily_to = $6, max_portions = $7,
                  deal_price_pesewas = COALESCE($8, deal_price_pesewas), regular_price_pesewas = CASE WHEN $8::int IS NULL THEN regular_price_pesewas ELSE $9 END WHERE id = $1`,
          [i.id, startsAt, endsAt, sc.mask, sc.from, sc.to, sc.maxPortions, newPrice.get(i.id) ?? null, mealOf.get(i.meal_id)!.price_pesewas]);
      }
      const addedNames: string[] = [];
      for (const id of add) {
        const meal = mealOf.get(id)!;
        const price = percentPrice(meal.price_pesewas, percent!, minPct, maxPct);
        if (price === null) throw bad("addMealIds", `${meal.name} is too cheap for a ${percent}% deal.`);
        await insertItem(m, vendorId, g.id, id, price, meal.price_pesewas, { startsAt, endsAt, mask: sc.mask, from: sc.from, to: sc.to, maxPortions: sc.maxPortions }, actor.userId);
        addedNames.push(meal.name);
      }
      await m.query(
        `UPDATE deal_groups SET name = $2, percent_off = $3, fixed_price_pesewas = $4, starts_at = $5, ends_at = $6, days_mask = $7, daily_from = $8, daily_to = $9, max_portions = $10, all_meals = $11, updated_at = now() WHERE id = $1`,
        [g.id, newName ?? g.name, percent, fixed, startsAt, endsAt, sc.mask, sc.from, sc.to, sc.maxPortions, g.all_meals && add.length === 0]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.MENU, action: AuditAction.DEAL_EDITED, entityType: "deal_groups", entityId: g.id,
        summary: `Edited deal "${newName ?? g.name}"`,
        oldValues: { name: g.name, percentOff: g.percent_off, endsAt: g.ends_at, maxPortions: g.max_portions }, newValues: { name: newName ?? g.name, percentOff: percent, endsAt, maxPortions: sc.maxPortions, added: addedNames }, meta }, m);
    });
    return this.get(actor, groupId);
  },

  /** Run again: a new deal with the same name, meals, discount, days, hours and limit, at new dates. The finished deal stays as it was. */
  async rerun(actor: VendorActor, groupId: string, input: { startsAt?: Date; endsAt: Date; name?: string | null }, meta: RequestMeta) {
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const g = await loadGroup(db, vendorId, groupId);
    const items = await loadItems(db, [g.id]);
    const mealIds = [...new Set(items.map((i) => i.meal_id))];
    const hasDiscount = g.percent_off !== null || g.fixed_price_pesewas !== null;
    if (!hasDiscount) throw Errors.invalidState("This deal can't be repeated. Start a new one.");
    const dealInput: DealInput = {
      name: input.name ?? g.name, startsAt: input.startsAt, endsAt: input.endsAt, days: daysOf(g.days_mask), dailyFrom: hhmm(g.daily_from), dailyTo: hhmm(g.daily_to), maxPortions: g.max_portions, rerunOf: g.id,
      ...(g.all_meals ? { allMeals: true } : { mealIds }),
      ...(g.percent_off !== null ? { percentOff: g.percent_off } : { dealPricePesewas: g.fixed_price_pesewas! }),
    };
    return this.create(actor, dealInput, meta);
  },

  /** Stops deals now. Orders already placed keep the price they were placed at. Select by `dealIds` (one meal inside a deal), `groupId` (the whole deal) or `all`. */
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

async function insertItem(m: Runner, vendorId: string, groupId: string, mealId: string, price: number, regular: number,
  sc: { startsAt: Date; endsAt: Date; mask: number; from: string | null; to: string | null; maxPortions: number | null }, userId: string) {
  return rowsOf<{ id: string }>(await m.query(
    `INSERT INTO meal_deals (vendor_id, meal_id, group_id, deal_price_pesewas, regular_price_pesewas, starts_at, ends_at, days_mask, daily_from, daily_to, max_portions, created_by_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [vendorId, mealId, groupId, price, regular, sc.startsAt, sc.endsAt, sc.mask, sc.from, sc.to, sc.maxPortions, userId]))[0].id;
}
