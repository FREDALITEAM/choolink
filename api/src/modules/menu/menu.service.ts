import { createHash } from "node:crypto";
import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { applyStockChange } from "@/modules/menu/stock";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { saveMealPhoto } from "@/lib/storage/imageUpload";
import { queueStorageDelete, flushStorageDeletesSoon } from "@/lib/storage/deleteQueue";

export const MAX_MEAL_IMAGES = 3;

export interface MealRow {
  id: string; vendor_id: string; category_id: string | null; name: string; description: string | null; price_pesewas: number;
  is_available: boolean; is_archived: boolean; prep_minutes: number | null; sort_order: number; stock_quantity?: number | null; auto_sold_out?: boolean; created_at: Date; updated_at: Date;
}
/** One price of an extra (an extra has 1 to 3 active ones). `label` is what the customer picks ("Drumstick", "Large"); it may be empty only when the extra has a single price. */
export interface OptionRow { id: string; extra_id: string; label: string | null; price_pesewas: number; is_available: boolean; is_archived: boolean; sort_order: number }
export interface ExtraRow { id: string; meal_id: string; name: string; max_quantity: number; is_available: boolean; is_archived: boolean; sort_order: number; options: OptionRow[] }

/** Longest label / most price options an extra can have. */
export const MAX_EXTRA_OPTIONS = 3;
class DuplicatePhoto extends Error {}
export interface ImageRow { id: string; meal_id: string; full_key: string; card_key: string; sort_order: number }

export const optionDto = (o: OptionRow) => ({ id: o.id, label: o.label, priceGhs: pesewasToGhs(o.price_pesewas), isAvailable: o.is_available, sortOrder: o.sort_order });

/**
 * An extra is one name with one or more prices. `priceGhs` is its lowest price (show "from GH₵10" when `hasPriceOptions`);
 * the customer picks one of `options` (send its id as `optionId` when ordering). `isAvailable` is the extra's own switch: an extra can
 * be chosen only when it is on AND the option picked is on (`options[].isAvailable`).
 */
export const extraDto = (e: ExtraRow) => {
  const options = e.options.filter((o) => !o.is_archived).sort((a, b) => a.sort_order - b.sort_order);
  return {
    id: e.id, name: e.name, priceGhs: pesewasToGhs(options.length ? Math.min(...options.map((o) => o.price_pesewas)) : 0), hasPriceOptions: options.length > 1,
    options: options.map(optionDto), maxQuantity: e.max_quantity, isAvailable: e.is_available, sortOrder: e.sort_order,
  };
};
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
  const exRows = (await q.query(`SELECT * FROM meal_extras WHERE meal_id = ANY($1::uuid[]) AND NOT is_archived ORDER BY sort_order, name`, [mealIds])) as Omit<ExtraRow, "options">[];
  const opts = exRows.length
    ? (await q.query(`SELECT * FROM meal_extra_options WHERE extra_id = ANY($1::uuid[]) AND NOT is_archived ORDER BY sort_order, created_at`, [exRows.map((e) => e.id)])) as OptionRow[]
    : [];
  const optsByExtra = new Map<string, OptionRow[]>();
  for (const o of opts) optsByExtra.set(o.extra_id, [...(optsByExtra.get(o.extra_id) ?? []), o]);
  const ex: ExtraRow[] = exRows.map((e) => ({ ...e, options: optsByExtra.get(e.id) ?? [] }));
  const im = (await q.query(`SELECT * FROM meal_images WHERE meal_id = ANY($1::uuid[]) ORDER BY sort_order, created_at`, [mealIds])) as ImageRow[];
  const extras = new Map<string, ExtraRow[]>(), images = new Map<string, ImageRow[]>();
  for (const e of ex) extras.set(e.meal_id, [...(extras.get(e.meal_id) ?? []), e]);
  for (const i of im) images.set(i.meal_id, [...(images.get(i.meal_id) ?? []), i]);
  return { extras, images };
}

export interface MealInput {
  name?: string; description?: string | null; categoryId?: string | null; pricePesewas?: number; prepMinutes?: number | null; sortOrder?: number; isAvailable?: boolean;
  /** Portions left (a whole number); null stops counting. Leave out to keep it as it is. */
  stockQuantity?: number | null;
  extras?: ExtraInput[];
}
/**
 * `options` are the prices of the extra (1 to 3). Leave it out on an existing extra to keep its prices as they are. `pricePesewas` is the
 * older way of sending a single price: it sets the price of an extra that has exactly one price (or creates it with one).
 * Options with an id are updated, new ones are added, and options left out are archived.
 */
export interface ExtraInput {
  id?: string; name: string; maxQuantity?: number; isAvailable?: boolean; sortOrder?: number;
  pricePesewas?: number;
  options?: { id?: string; label: string | null; pricePesewas: number; isAvailable?: boolean; sortOrder?: number }[];
}

/** Checks a list of extras before anything is written: unique names (case-insensitive), 1 to 3 options each, labels required and unique when there are several. */
export function validateExtras(list: ExtraInput[]) {
  const names = new Set<string>();
  list.forEach((e, i) => {
    const key = e.name.trim().toLowerCase();
    if (names.has(key)) throw Errors.validation([{ field: `extras[${i}].name`, message: `This meal already has an extra called "${e.name}". Give each extra a different name and use price options for different prices.` }]);
    names.add(key);
    if (e.options !== undefined && e.pricePesewas !== undefined) throw Errors.validation([{ field: `extras[${i}]`, message: "Send either options or priceGhs, not both" }]);
    if (!e.id && e.options === undefined && e.pricePesewas === undefined) throw Errors.validation([{ field: `extras[${i}].options`, message: "A new extra needs at least one price" }]);
    if (e.options === undefined) return;
    if (e.options.length < 1 || e.options.length > MAX_EXTRA_OPTIONS) throw Errors.validation([{ field: `extras[${i}].options`, message: `An extra needs 1 to ${MAX_EXTRA_OPTIONS} price options` }]);
    const labels = new Set<string>();
    e.options.forEach((o, j) => {
      const label = o.label?.trim() ?? "";
      if (e.options!.length > 1 && !label) throw Errors.validation([{ field: `extras[${i}].options[${j}].label`, message: "Give each price option a name (for example Small and Large) when an extra has more than one price" }]);
      if (label && labels.has(label.toLowerCase())) throw Errors.validation([{ field: `extras[${i}].options[${j}].label`, message: `Two price options of "${e.name}" are both called "${label}"` }]);
      labels.add(label.toLowerCase());
    });
  });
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
 * Every extra has 1 to 3 price options, synced the same way (see syncOptions). Names stay unique per meal and labels unique per extra:
 * the unique indexes are checked row by row, so dropped rows are archived first and renamed rows go through a temporary name,
 * which lets two extras swap names in one save. Everything runs in the caller's transaction, with the meal row locked.
 */
async function syncExtras(m: EntityManager, mealId: string, list: NonNullable<MealInput["extras"]>) {
  validateExtras(list);
  const current = (await m.query(`SELECT id, name FROM meal_extras WHERE meal_id = $1 AND NOT is_archived`, [mealId])) as { id: string; name: string }[];
  const currentById = new Map(current.map((c) => [c.id, c]));
  for (const [i, e] of list.entries()) {
    if (e.id && !currentById.has(e.id)) throw Errors.validation([{ field: `extras[${i}].id`, message: "This extra does not belong to the meal" }]);
  }
  const keep = new Set(list.flatMap((e) => (e.id ? [e.id] : [])));
  const drop = current.map((c) => c.id).filter((id) => !keep.has(id));
  if (drop.length) {
    await m.query(`UPDATE meal_extras SET is_archived = true, is_available = false WHERE id = ANY($1::uuid[])`, [drop]);
    await m.query(`UPDATE meal_extra_options SET is_archived = true WHERE extra_id = ANY($1::uuid[]) AND NOT is_archived`, [drop]);
  }
  const renamed = list.filter((e) => e.id && currentById.get(e.id)!.name.toLowerCase() !== e.name.toLowerCase()).map((e) => e.id!);
  if (renamed.length) await m.query(`UPDATE meal_extras SET name = 'tmp-' || id::text WHERE id = ANY($1::uuid[])`, [renamed]);

  for (const [i, e] of list.entries()) {
    let extraId: string;
    if (e.id) {
      await m.query(
        `UPDATE meal_extras SET name=$3, max_quantity=COALESCE($4, max_quantity), is_available=COALESCE($5, is_available), sort_order=$6 WHERE id=$1 AND meal_id=$2 AND NOT is_archived`,
        [e.id, mealId, e.name, e.maxQuantity ?? null, e.isAvailable ?? null, e.sortOrder ?? i]);
      extraId = e.id;
    } else {
      extraId = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO meal_extras (meal_id, name, max_quantity, is_available, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [mealId, e.name, e.maxQuantity ?? 1, e.isAvailable ?? true, e.sortOrder ?? i]))[0].id;
    }
    await syncOptions(m, extraId, e, i);
  }
}

/** Updates the price options of one extra. Options with an id are updated, new ones added, options left out archived; 1 to 3 stay active. */
async function syncOptions(m: EntityManager, extraId: string, e: ExtraInput, index: number) {
  const current = (await m.query(`SELECT id, label FROM meal_extra_options WHERE extra_id = $1 AND NOT is_archived ORDER BY sort_order, created_at`, [extraId])) as { id: string; label: string | null }[];
  let options = e.options;
  if (options === undefined) {
    if (e.pricePesewas === undefined) return; // prices untouched
    if (current.length > 1) throw Errors.validation([{ field: `extras[${index}].options`, message: `"${e.name}" has several prices. Send its options to change them.` }]);
    options = [{ id: current[0]?.id, label: current[0]?.label ?? null, pricePesewas: e.pricePesewas }];
  }
  const currentById = new Map(current.map((c) => [c.id, c]));
  for (const [j, o] of options.entries()) {
    if (o.id && !currentById.has(o.id)) throw Errors.validation([{ field: `extras[${index}].options[${j}].id`, message: "This option does not belong to the extra" }]);
  }
  const keep = new Set(options.flatMap((o) => (o.id ? [o.id] : [])));
  const drop = current.map((c) => c.id).filter((id) => !keep.has(id));
  if (drop.length) await m.query(`UPDATE meal_extra_options SET is_archived = true WHERE id = ANY($1::uuid[])`, [drop]);
  const norm = (l: string | null | undefined) => (l?.trim() ? l.trim() : null);
  const relabelled = options.filter((o) => o.id && (currentById.get(o.id)!.label ?? "").toLowerCase() !== (norm(o.label) ?? "").toLowerCase()).map((o) => o.id!);
  if (relabelled.length) await m.query(`UPDATE meal_extra_options SET label = CASE WHEN label IS NULL THEN NULL ELSE 'tmp-' || id::text END WHERE id = ANY($1::uuid[])`, [relabelled]);
  for (const [j, o] of options.entries()) {
    if (o.id) {
      await m.query(`UPDATE meal_extra_options SET label=$2, price_pesewas=$3, is_available=COALESCE($4, is_available), sort_order=$5 WHERE id=$1 AND extra_id=$6 AND NOT is_archived`,
        [o.id, norm(o.label), o.pricePesewas, o.isAvailable ?? null, o.sortOrder ?? j, extraId]);
    } else {
      await m.query(`INSERT INTO meal_extra_options (extra_id, label, price_pesewas, is_available, sort_order) VALUES ($1,$2,$3,$4,$5)`,
        [extraId, norm(o.label), o.pricePesewas, o.isAvailable ?? true, o.sortOrder ?? j]);
    }
  }
}

/** The vendor's own sold-out / back-on switch. A counted meal at 0 cannot be switched on without adding stock; the vendor's choice replaces the system's. */
export async function manualAvailability(m: EntityManager, mealId: string, isAvailable: boolean) {
  const r = rowsOf<{ stock_quantity: number | null }>(await m.query(`SELECT stock_quantity FROM meals WHERE id = $1`, [mealId]))[0];
  if (isAvailable && r && r.stock_quantity === 0) throw Errors.invalidState("This meal has 0 portions left. Add stock first, then switch it on.");
  await m.query(`UPDATE meals SET is_available = $2, auto_sold_out = false WHERE id = $1`, [mealId, isAvailable]);
}

export const MenuService = {
  async list(actor: VendorActor, opts: { includeArchived?: boolean }) {
    const db = await getDataSource();
    const meals = (await db.query(
      `SELECT m.*, c.name AS category_name FROM meals m LEFT JOIN categories c ON c.id = m.category_id
        WHERE m.vendor_id = $1 AND ($2::boolean OR NOT m.is_archived) ORDER BY m.is_archived, m.sort_order, m.name`,
      [actor.vendor.vendorId, !!opts.includeArchived])) as (MealRow & { category_name: string | null })[];
    const parts = await loadMealParts(db, meals.map((x) => x.id));
    return meals.map((x) => ({ ...mealDto(x, parts.extras.get(x.id) ?? [], parts.images.get(x.id) ?? [], x.category_name), stockQuantity: x.stock_quantity ?? null, soldOutBySystem: !!x.auto_sold_out }));
  },

  async get(actor: VendorActor, mealId: string) {
    const db = await getDataSource();
    const meal = await ownMeal(db, actor.vendor.vendorId, mealId);
    const parts = await loadMealParts(db, [meal.id]);
    return { ...mealDto(meal, parts.extras.get(meal.id) ?? [], parts.images.get(meal.id) ?? []), stockQuantity: meal.stock_quantity ?? null, soldOutBySystem: !!meal.auto_sold_out };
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
      if (input.stockQuantity !== undefined) await applyStockChange(m, row.id, input.stockQuantity);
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
                prep_minutes = CASE WHEN $8::boolean THEN $9 ELSE prep_minutes END, sort_order = COALESCE($10, sort_order)
          WHERE id = $1`,
        [mealId, input.name ?? null, input.description !== undefined, input.description ?? null, input.categoryId !== undefined, input.categoryId ?? null,
         input.pricePesewas ?? null, input.prepMinutes !== undefined, input.prepMinutes ?? null, input.sortOrder ?? null]);
      if (input.isAvailable !== undefined) await manualAvailability(m, mealId, input.isAvailable);
      if (input.extras) await syncExtras(m, mealId, input.extras);
      if (input.stockQuantity !== undefined) await applyStockChange(m, mealId, input.stockQuantity);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.MENU, action: AuditAction.MEAL_UPDATED, entityType: "meals", entityId: mealId,
        oldValues: input.pricePesewas !== undefined ? { price: before.price_pesewas } : undefined, newValues: { ...input, extras: input.extras ? input.extras.length : undefined }, meta }, m);
    });
    return this.get(actor, mealId);
  },

  /** Quick switches used during service: sold out / back on. Staff can use them. */
  async setAvailability(actor: VendorActor, mealId: string, isAvailable: boolean) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await ownMeal(m, actor.vendor.vendorId, mealId, true);
      await manualAvailability(m, mealId, isAvailable);
    });
    return this.get(actor, mealId);
  },
  async setExtraAvailability(actor: VendorActor, mealId: string, extraId: string, isAvailable: boolean) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    const r = rowsOf<{ id: string }>(await db.query(`UPDATE meal_extras SET is_available = $3 WHERE id = $1 AND meal_id = $2 AND NOT is_archived RETURNING id`, [extraId, mealId, isAvailable]));
    if (!r.length) throw Errors.notFound("Extra");
    return this.get(actor, mealId);
  },

  /** Sold out / back on for ONE price of an extra (e.g. the large portion), without touching the others. */
  async setOptionAvailability(actor: VendorActor, mealId: string, extraId: string, optionId: string, isAvailable: boolean) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    const r = rowsOf<{ id: string }>(await db.query(
      `UPDATE meal_extra_options o SET is_available = $4 FROM meal_extras e
        WHERE o.id = $1 AND o.extra_id = e.id AND e.id = $2 AND e.meal_id = $3 AND NOT e.is_archived AND NOT o.is_archived RETURNING o.id`, [optionId, extraId, mealId, isAvailable]));
    if (!r.length) throw Errors.notFound("Price option");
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

  /**
   * Adds one photo (ONE stored object). Idempotent: the same bytes sent to the same meal again (double click, retry) return the existing
   * photo instead of storing a copy. The limit check and insert run under a per-meal lock so parallel uploads cannot exceed the cap.
   */
  async addImage(actor: VendorActor, mealId: string, file: { buffer: Buffer; originalName: string }) {
    const db = await getDataSource();
    const meal = await ownMeal(db, actor.vendor.vendorId, mealId);
    const hash = createHash("sha256").update(file.buffer).digest("hex");
    const exists = async (m: { query: (q: string, p: unknown[]) => Promise<unknown> }) =>
      rowsOf(await m.query(`SELECT 1 FROM meal_images WHERE meal_id = $1 AND content_hash = $2`, [meal.id, hash])).length > 0;
    const full = () => appError(ErrorCodes.IMAGE_LIMIT_REACHED, `A meal can have at most ${MAX_MEAL_IMAGES} photos`, 409, "image_limit_reached");
    const count = async (m: { query: (q: string, p: unknown[]) => Promise<unknown> }) =>
      rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM meal_images WHERE meal_id = $1`, [meal.id]))[0].n;

    if (await exists(db)) return this.get(actor, mealId); // same photo already there: nothing to store
    if ((await count(db)) >= MAX_MEAL_IMAGES) throw full();
    try {
      await saveMealPhoto({ file, folder: `vendors/${meal.vendor_id}/meals/${meal.id}`,
        persist: (key) => db.transaction(async (m) => {
          await m.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`meal_images:${meal.id}`]);
          if (await exists(m)) throw new DuplicatePhoto();
          const n = await count(m);
          if (n >= MAX_MEAL_IMAGES) throw full();
          await m.query(`INSERT INTO meal_images (meal_id, full_key, card_key, sort_order, content_hash) VALUES ($1,$2,$2,$3,$4)`, [meal.id, key, n, hash]);
        }) });
    } catch (e) {
      if (!(e instanceof DuplicatePhoto)) throw e; // the extra copy was already removed from storage
    }
    return this.get(actor, mealId);
  },

  async removeImage(actor: VendorActor, mealId: string, imageId: string) {
    const db = await getDataSource();
    await ownMeal(db, actor.vendor.vendorId, mealId);
    await db.transaction(async (m) => {
      const r = rowsOf<ImageRow>(await m.query(`DELETE FROM meal_images WHERE id = $1 AND meal_id = $2 RETURNING *`, [imageId, mealId]));
      if (!r.length) throw Errors.notFound("Photo");
      // Old orders show the card photo they were placed with, so a photo still used by an order is kept in storage.
      const used = rowsOf(await m.query(`SELECT 1 FROM order_items WHERE image_key = ANY($1::text[]) LIMIT 1`, [[r[0].card_key, r[0].full_key]]));
      if (r[0].card_key === r[0].full_key) {
        await queueStorageDelete(m, [used.length ? null : r[0].full_key], "meal_photo_removed");
      } else {
        const cardUsed = rowsOf(await m.query(`SELECT 1 FROM order_items WHERE image_key = $1 LIMIT 1`, [r[0].card_key]));
        await queueStorageDelete(m, [r[0].full_key, cardUsed.length ? null : r[0].card_key], "meal_photo_removed");
      }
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
