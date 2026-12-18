import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { rowsOf } from "@/lib/money/money";
import { MarketplaceService } from "@/modules/marketplace/marketplace.service";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * Favourites: a customer's saved meals and vendors. Saving is idempotent (saving twice is one favourite), the limit
 * `favourites.max_per_user` is checked under a per-customer lock so parallel taps cannot pass it, and only live things can be saved
 * (meal not archived, vendor selling). A favourite whose meal is later archived, or whose vendor stops selling, stays saved but is
 * not listed until it is live again.
 */
const SELLING = `v.status = 'VERIFIED' AND v.payout_status = 'ACTIVE'`;
type Page = { page: number; limit: number; skip: number };

async function enabled() { return (await PlatformSettingService.value("favourites.enabled")) === true; }

async function save(userId: string, target: { mealId: string } | { vendorId: string }) {
  const db = await getDataSource();
  if (!(await enabled())) throw Errors.invalidState("Favourites are switched off at the moment");
  const isMeal = "mealId" in target;
  return db.transaction(async (m) => {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fav:${userId}`]);
    const live = rowsOf<{ id: string }>(await m.query(isMeal
      ? `SELECT m.id FROM meals m JOIN vendors v ON v.id = m.vendor_id WHERE m.id = $1 AND NOT m.is_archived AND ${SELLING}`
      : `SELECT v.id FROM vendors v WHERE v.id = $1 AND ${SELLING}`, [isMeal ? target.mealId : (target as { vendorId: string }).vendorId]))[0];
    if (!live) throw Errors.notFound(isMeal ? "Meal" : "Vendor");
    const has = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM favourites WHERE user_id = $1 AND ${isMeal ? "meal_id" : "vendor_id"} = $2`, [userId, live.id]))[0].n > 0;
    const total = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM favourites WHERE user_id = $1`, [userId]))[0].n;
    if (has) return { favourited: true, total };
    const max = Number(await PlatformSettingService.value("favourites.max_per_user", m));
    if (total >= max) throw Errors.invalidState(`You can save up to ${max} favourites. Remove some to add more.`);
    await m.query(isMeal ? `INSERT INTO favourites (user_id, meal_id) VALUES ($1, $2) ON CONFLICT DO NOTHING` : `INSERT INTO favourites (user_id, vendor_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, live.id]);
    return { favourited: true, total: total + 1 };
  });
}

async function remove(userId: string, col: "meal_id" | "vendor_id", id: string) {
  const db = await getDataSource();
  await db.query(`DELETE FROM favourites WHERE user_id = $1 AND ${col} = $2`, [userId, id]);
  const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM favourites WHERE user_id = $1`, [userId]))[0].n;
  return { favourited: false, total };
}

export const FavouriteService = {
  saveMeal: (userId: string, mealId: string) => save(userId, { mealId }),
  saveVendor: (userId: string, vendorId: string) => save(userId, { vendorId }),
  removeMeal: (userId: string, mealId: string) => remove(userId, "meal_id", mealId),
  removeVendor: (userId: string, vendorId: string) => remove(userId, "vendor_id", vendorId),

  /** Every saved id (live or not), for painting the hearts on cards. */
  async ids(userId: string) {
    const db = await getDataSource();
    const rows = rowsOf<{ meal_id: string | null; vendor_id: string | null }>(await db.query(`SELECT meal_id, vendor_id FROM favourites WHERE user_id = $1`, [userId]));
    return { enabled: await enabled(), mealIds: rows.filter((r) => r.meal_id).map((r) => r.meal_id as string), vendorIds: rows.filter((r) => r.vendor_id).map((r) => r.vendor_id as string) };
  },

  async listMeals(userId: string, p: Page) {
    const db = await getDataSource();
    if (!(await enabled())) return { enabled: false, items: [], meta: buildPaginationMeta(0, p.page, p.limit) };
    const from = `FROM favourites f JOIN meals m ON m.id = f.meal_id JOIN vendors v ON v.id = m.vendor_id WHERE f.user_id = $1 AND NOT m.is_archived AND ${SELLING}`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n ${from}`, [userId]))[0].n;
    const rows = rowsOf<{ meal_id: string; created_at: Date }>(await db.query(`SELECT f.meal_id, f.created_at ${from} ORDER BY f.created_at DESC, f.id LIMIT $2 OFFSET $3`, [userId, p.limit, p.skip]));
    const cards = await MarketplaceService.cardsByMealIds(rows.map((r) => r.meal_id));
    const at = new Map(rows.map((r) => [r.meal_id, r.created_at]));
    return { enabled: true, items: cards.map((c) => ({ ...c, favouritedAt: at.get(c.id) ?? null })), meta: buildPaginationMeta(total, p.page, p.limit) };
  },

  async listVendors(userId: string, p: Page) {
    const db = await getDataSource();
    if (!(await enabled())) return { enabled: false, items: [], meta: buildPaginationMeta(0, p.page, p.limit) };
    const from = `FROM favourites f JOIN vendors v ON v.id = f.vendor_id WHERE f.user_id = $1 AND ${SELLING}`;
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n ${from}`, [userId]))[0].n;
    const rows = rowsOf<{ vendor_id: string; created_at: Date }>(await db.query(`SELECT f.vendor_id, f.created_at ${from} ORDER BY f.created_at DESC, f.id LIMIT $2 OFFSET $3`, [userId, p.limit, p.skip]));
    const cards = await MarketplaceService.vendorCardsByIds(rows.map((r) => r.vendor_id));
    const at = new Map(rows.map((r) => [r.vendor_id, r.created_at]));
    return { enabled: true, items: cards.map((c) => ({ ...c, favouritedAt: at.get(c.id) ?? null })), meta: buildPaginationMeta(total, p.page, p.limit) };
  },
};
