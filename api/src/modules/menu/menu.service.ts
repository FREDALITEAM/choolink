import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { saveMealPhoto } from "@/lib/storage/imageUpload";
import { queueStorageDelete, flushStorageDeletesSoon } from "@/lib/storage/deleteQueue";

export const MAX_MEAL_IMAGES = 3;

export interface MealRow {
  id: string; vendor_id: string; category_id: string | null; name: string; description: string | null; price_pesewas: number;
  is_available: boolean; is_archived: boolean; prep_minutes: number | null; sort_order: number; created_at: Date; updated_at: Date;
}
export interface ExtraRow { id: string; meal_id: string; name: string; price_pesewas: number; max_quantity: number; is_available: boolean; is_archived: boolean; sort_order: number }
export interface ImageRow { id: string; meal_id: string; full_key: string; card_key: string; sort_order: number }

export const extraDto = (e: ExtraRow) => ({ id: e.id, name: e.name, priceGhs: pesewasToGhs(e.price_pesewas), maxQuantity: e.max_quantity, isAvailable: e.is_available, sortOrder: e.sort_order });
export const imageDto = (i: ImageRow) => ({ id: i.id, url: resolveImageUrl(i.full_key), cardUrl: resolveImageUrl(i.card_key), sortOrder: i.sort_order });

export function mealDto(m: MealRow, extras: ExtraRow[], images: ImageRow[], categoryName?: string | null) {
  return {
    id: m.id, vendorId: m.vendor_id, categoryId: m.category_id, categoryName: categoryName ?? null, name: m.name, description: m.description,
    priceGhs: pesewasToGhs(m.price_pesewas), isAvailable: m.is_available, isArchived: m.is_archived, prepMinutes: m.prep_minutes, sortOrder: m.sort_order,
    images: images.map(imageDto), extras: extras.filter((e) => !e.is_archived).map(extraDto), createdAt: m.created_at, updatedAt: m.updated_at,
  };
}

/** Loads extras and images for many meals in two queries. */
export async function loadMealParts(q: EntityManager | Awaited<ReturnType<typeof getDataSource>>, mealIds: string[]) {
  if (!mealIds.length) return { extras: new Map<string, ExtraRow[]>(), images: new Map<string, ImageRow[]>() };
  const ex = (await q.query(`SELECT * FROM meal_extras WHERE meal_id = ANY($1::uuid[]) AND NOT is_archived ORDER BY sort_order, name`, [mealIds])) as ExtraRow[];
  const im = (await q.query(`SELECT * FROM meal_images WHERE meal_id = ANY($1::uuid[]) ORDER BY sort_order, created_at`, [mealIds])) as ImageRow[];
  const extras = new Map<string, ExtraRow[]>(), images = new Map<string, ImageRow[]>();
  for (const e of ex) extras.set(e.meal_id, [...(extras.get(e.meal_id) ?? []), e]);
  for (const i of im) images.set(i.meal_id, [...(images.get(i.meal_id) ?? []), i]);
  return { extras, images };
}

export interface MealInput {
  name?: string; description?: string | null; categoryId?: string | null; pricePesewas?: number; prepMinutes?: number | null; sortOrder?: number; isAvailable?: boolean;
  extras?: { id?: string; name: string; pricePesewas: number; maxQuantity?: number; isAvailable?: boolean; sortOrder?: number }[];
}

async function ownMeal(m: EntityManager | Awaited<ReturnType<typeof getDataSource>>, vendorId: string, mealId: string, lock = false): Promise<MealRow> {
  const row = rowsOf<MealRow>(await m.query(`SELECT * FROM meals WHERE id = $1 AND vendor_id = $2 ${lock ? "FOR UPDATE" : ""}`, [mealId, vendorId]))[0];
  if (!row) throw Errors.notFound("Meal");
  return row;
}

async function assertCategory(m: EntityManager, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const ok = rowsOf(await m.query(`SELECT 1 FROM categories WHERE id = $1 AND is_active`, [categoryId]));
  if (!ok.length) throw Errors.validation([{ field: "categoryId", message: "categoryId is not an active food category" }]);
}

/**
 * Extras are edited as a list with the meal: rows with an id are updated, new rows are added, and rows left out are ARCHIVED (never
 * deleted, because past orders point at them). Each extra has its own availability: switching off "Egg" never hides the meal.
 */
async function syncExtras(m: EntityManager, mealId: string, list: NonNullable<MealInput["extras"]>) {
  const current = (await m.query(`SELECT id FROM meal_extras WHERE meal_id = $1 AND NOT is_archived`, [mealId])) as { id: string }[];
  const keep = new Set<string>();
  for (const [i, e] of list.entries()) {
    if (e.id) {
      const r = rowsOf<{ id: string }>(await m.query(
        `UPDATE meal_extras SET name=$3, price_pesewas=$4, max_quantity=COALESCE($5, max_quantity), is_available=COALESCE($6, is_available), sort_order=$7
          WHERE id=$1 AND meal_id=$2 AND NOT is_archived RETURNING id`,
        [e.id, mealId, e.name, e.pricePesewas, e.maxQuantity ?? null, e.isAvailable ?? null, e.sortOrder ?? i]));
      if (!r.length) throw Errors.validation([{ field: `extras[${i}].id`, message: "This extra does not belong to the meal" }]);
      keep.add(e.id);
    } else {
      const r = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO meal_extras (meal_id, name, price_pesewas, max_quantity, is_available, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [mealId, e.name, e.pricePesewas, e.maxQuantity ?? 1, e.isAvailable ?? true, e.sortOrder ?? i]));
      keep.add(r[0].id);
    }
  }
  const drop = current.map((c) => c.id).filter((id) => !keep.has(id));
  if (drop.length) await m.query(`UPDATE meal_extras SET is_archived = true, is_available = false WHERE id = ANY($1::uuid[])`, [drop]);
}

export const MenuService = {
  async list(actor: VendorActor, opts: { includeArchived?: boolean }) {
    const db = await getDataSource();
    const meals = (await db.query(
      `SELECT m.*, c.name AS category_name FROM meals m LEFT JOIN categories c ON c.id = m.category_id
        WHERE m.vendor_id = $1 AND ($2::boolean OR NOT m.is_archived) ORDER BY m.is_archived, m.sort_order, m.name`,
      [actor.vendor.vendorId, !!opts.includeArchived])) as (MealRow & { category_name: string | null })[];
    const parts = await loadMealParts(db, meals.map((x) => x.id));
    return meals.map((x) => mealDto(x, parts.extras.get(x.id) ?? [], parts.images.get(x.id) ?? [], x.category_name));
  },

  async get(actor: VendorActor, mealId: string) {
    const db = await getDataSource();
    const meal = await ownMeal(db, actor.vendor.vendorId, mealId);
    const parts = await loadMealParts(db, [meal.id]);
    return mealDto(meal, parts.extras.get(meal.id) ?? [], parts.images.get(meal.id) ?? []);
  },

  async create(actor: VendorActor, input: MealInput, meta: RequestMeta) {
    const db = await getDataSource();
    const id = await db.transaction(async (m) => {
      const n = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM meals WHERE vendor_id = $1 AND NOT is_archived`, [actor.vendor.vendorId]))[0].n;
      if (n >= 300) throw Errors.invalidState("A menu can have at most 300 meals. Archive some first.");
      await assertCategory(m, input.categoryId);
      const row = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO meals (vendor_id, category_id, name, description, price_pesewas, prep_minutes, sort_order, is_available) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [actor.vendor.vendorId, input.categoryId ?? null, input.name, input.description ?? null, input.pricePesewas, input.prepMinutes ?? null, input.sortOrder ?? 0, input.isAvailable ?? true]))[0];
      if (input.extras) await syncExtras(m, row.id, input.extras);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.MENU, action: AuditAction.MEAL_CREATED, entityType: "meals", entityId: row.id, summary: input.name, meta }, m);
      return row.id;
    });
    return this.get(actor, id);
  },

  /** Price changes apply to new orders only: orders already placed keep the price in their snapshot. */
  async update(actor: VendorActor, mealId: string, input: MealInput, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const before = await ownMeal(m, actor.vendor.vendorId, mealId, true);
      if (before.is_archived) throw Errors.invalidState("This meal is archived. Restore it first.");
      if (input.categoryId !== undefined) await assertCategory(m, input.categoryId);
      await m.query(
        `UPDATE meals SET name = COALESCE($2, name), description = CASE WHEN $3::boolean THEN $4 ELSE description END,
                category_id = CASE WHEN $5::boolean THEN $6::uuid ELSE category_id END, price_pesewas = COALESCE($7, price_pesewas),
                prep_minutes = CASE WHEN $8::boolean THEN $9 ELSE prep_minutes END, sort_order = COALESCE($10, sort_order), is_available = COALESCE($11, is_available)
          WHERE id = $1`,
        [mealId, input.name ?? null, input.description !== undefined, input.description ?? null, input.categoryId !== undefined, input.categoryId ?? null,
         input.pricePesewas ?? null, input.prepMinutes !== undefined, input.prepMinutes ?? null, input.sortOrder ?? null, input.isAvailable ?? null]);
      if (input.extras) await syncExtras(m, mealId, input.extras);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.MENU, action: AuditAction.MEAL_UPDATED, entityType: "meals", entityId: mealId,
        oldValues: input.pricePesewas !== undefined ? { price: before.price_pesewas } : undefined, newValues: { ...input, extras: input.extras ? input.extras.length : undefined }, meta }, m);
    });
    return this.get(actor, mealId);
  },

  /** Quick switches used during service: sold out / back on. Staff can use them. */
  async setAvailability(actor: VendorActor, mealId: string, isAvailable: boolean) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    await db.query(`UPDATE meals SET is_available = $2 WHERE id = $1`, [mealId, isAvailable]);
    return this.get(actor, mealId);
  },
  async setExtraAvailability(actor: VendorActor, mealId: string, extraId: string, isAvailable: boolean) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    const r = rowsOf<{ id: string }>(await db.query(`UPDATE meal_extras SET is_available = $3 WHERE id = $1 AND meal_id = $2 AND NOT is_archived RETURNING id`, [extraId, mealId, isAvailable]));
    if (!r.length) throw Errors.notFound("Extra");
    return this.get(actor, mealId);
  },

  /** Meals are archived, never deleted: orders keep pointing at them. Archived meals disappear from the marketplace. */
  async archive(actor: VendorActor, mealId: string, archived: boolean, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await ownMeal(m, actor.vendor.vendorId, mealId, true);
      await m.query(`UPDATE meals SET is_archived = $2, is_available = CASE WHEN $2 THEN false ELSE is_available END WHERE id = $1`, [mealId, archived]);
      if (archived) await m.query(`UPDATE promotions SET is_active = false WHERE meal_id = $1`, [mealId]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.MENU, action: AuditAction.MEAL_ARCHIVED, entityType: "meals", entityId: mealId, newValues: { archived }, meta }, m);
    });
    return this.get(actor, mealId);
  },

  async addImage(actor: VendorActor, mealId: string, file: { buffer: Buffer; originalName: string }) {
    const db = await getDataSource();
    const meal = await ownMeal(db, actor.vendor.vendorId, mealId);
    const n = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM meal_images WHERE meal_id = $1`, [meal.id]))[0].n;
    if (n >= MAX_MEAL_IMAGES) throw appError(ErrorCodes.IMAGE_LIMIT_REACHED, `A meal can have at most ${MAX_MEAL_IMAGES} photos`, 409, "image_limit_reached");
    await saveMealPhoto({ file, folder: `vendors/${meal.vendor_id}/meals/${meal.id}`,
      persist: ({ fullKey, cardKey }) => db.query(`INSERT INTO meal_images (meal_id, full_key, card_key, sort_order) VALUES ($1,$2,$3,$4)`, [meal.id, fullKey, cardKey, n]) });
    return this.get(actor, mealId);
  },

  async removeImage(actor: VendorActor, mealId: string, imageId: string) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    await db.transaction(async (m) => {
      const r = rowsOf<ImageRow>(await m.query(`DELETE FROM meal_images WHERE id = $1 AND meal_id = $2 RETURNING *`, [imageId, mealId]));
      if (!r.length) throw Errors.notFound("Photo");
      // Old orders show the card photo they were placed with, so a photo still used by an order is kept in storage.
      const used = rowsOf(await m.query(`SELECT 1 FROM order_items WHERE image_key = $1 LIMIT 1`, [r[0].card_key]));
      await queueStorageDelete(m, [r[0].full_key, used.length ? null : r[0].card_key], "meal_photo_removed");
    });
    flushStorageDeletesSoon();
    return this.get(actor, mealId);
  },

  /** Sets the photo order: the first one is the cover shown on food cards. */
  async reorderImages(actor: VendorActor, mealId: string, imageIds: string[]) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    await db.transaction(async (m) => {
      for (const [i, id] of imageIds.entries()) await m.query(`UPDATE meal_images SET sort_order = $3 WHERE id = $1 AND meal_id = $2`, [id, mealId, i]);
    });
    return this.get(actor, mealId);
  },
};
