import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";
import { applyStockChange } from "@/modules/menu/stock";
import { manualAvailability } from "@/modules/menu/menu.service";

export type BulkAction = "SET_AVAILABLE" | "SET_SOLD_OUT" | "ARCHIVE" | "RESTORE" | "MOVE_CATEGORY" | "PRICE_PERCENT" | "SET_STOCK" | "STOP_STOCK";
export const BULK_ACTIONS: BulkAction[] = ["SET_AVAILABLE", "SET_SOLD_OUT", "ARCHIVE", "RESTORE", "MOVE_CATEGORY", "PRICE_PERCENT", "SET_STOCK", "STOP_STOCK"];
export interface BulkInput { mealIds?: string[]; allMeals?: boolean; action: BulkAction; categoryId?: string | null; percent?: number; stockQuantity?: number }

/** New price after a percent change, rounded to the nearest GH₵0.10 (never below GH₵0.10, never above GH₵100,000). */
export function adjustedPrice(price: number, percent: number): number {
  return Math.min(10_000_000, Math.max(10, Math.round((price * (100 + percent)) / 100 / 10) * 10));
}

/** One edit for many meals of the store, all or nothing for the checks that apply to the whole request; per-meal problems are skipped and reported. */
export async function bulkEditMeals(actor: VendorActor, input: BulkInput, meta: RequestMeta) {
  const bad = (field: string, message: string) => Errors.validation([{ field, message }], message);
  const hasList = !!input.mealIds?.length;
  if (hasList === !!input.allMeals) throw bad("mealIds", "Choose meals (mealIds) or all meals (allMeals), not both and not neither");
  if (input.action === "PRICE_PERCENT" && (input.percent === undefined || !Number.isInteger(input.percent) || input.percent === 0 || input.percent < -50 || input.percent > 100)) throw bad("percent", "percent must be a whole number from -50 to 100, not 0");
  if (input.action === "SET_STOCK" && (input.stockQuantity === undefined || !Number.isInteger(input.stockQuantity) || input.stockQuantity < 0 || input.stockQuantity > 100000)) throw bad("stockQuantity", "stockQuantity must be a whole number from 0");
  if (input.action === "MOVE_CATEGORY" && input.categoryId === undefined) throw bad("categoryId", "categoryId is needed (null removes the category)");
  const db = await getDataSource();
  const vendorId = actor.vendor.vendorId;
  const done: string[] = []; const skipped: { mealId: string; mealName: string; reason: string; message: string }[] = [];
  await db.transaction(async (m) => {
    if (input.action === "MOVE_CATEGORY" && input.categoryId && !rowsOf(await m.query(`SELECT 1 FROM categories WHERE id = $1`, [input.categoryId])).length) throw Errors.notFound("Category");
    const ids = input.allMeals ? null : [...new Set(input.mealIds)];
    const meals = rowsOf<{ id: string; name: string; price_pesewas: number; is_archived: boolean; stock_quantity: number | null }>(await m.query(
      `SELECT id, name, price_pesewas, is_archived, stock_quantity FROM meals WHERE vendor_id = $1 AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[])) ORDER BY id FOR UPDATE`, [vendorId, ids]));
    if (ids && meals.length !== ids.length) throw Errors.notFound("Meal");
    const skip = (x: { id: string; name: string }, reason: string, message: string) => skipped.push({ mealId: x.id, mealName: x.name, reason, message });
    for (const x of meals) {
      const archivedOnly = input.action === "RESTORE";
      if (input.allMeals && x.is_archived && !archivedOnly) continue; // "all meals" means the live menu
      if (x.is_archived && !archivedOnly) { skip(x, "ARCHIVED", `${x.name} is archived. Restore it first.`); continue; }
      if (!x.is_archived && archivedOnly) { if (!input.allMeals) skip(x, "NOT_ARCHIVED", `${x.name} is not archived.`); continue; }
      switch (input.action) {
        case "SET_AVAILABLE":
          if (x.stock_quantity === 0) { skip(x, "NO_STOCK", `${x.name} has 0 portions left. Add stock first.`); continue; }
          await manualAvailability(m, x.id, true); break;
        case "SET_SOLD_OUT": await manualAvailability(m, x.id, false); break;
        case "ARCHIVE":
          await m.query(`UPDATE meals SET is_archived = true, is_available = false WHERE id = $1`, [x.id]);
          await m.query(`UPDATE promotions SET is_active = false WHERE meal_id = $1`, [x.id]); break;
        case "RESTORE": await m.query(`UPDATE meals SET is_archived = false WHERE id = $1`, [x.id]); break;
        case "MOVE_CATEGORY": await m.query(`UPDATE meals SET category_id = $2 WHERE id = $1`, [x.id, input.categoryId ?? null]); break;
        case "PRICE_PERCENT": {
          const np = adjustedPrice(x.price_pesewas, input.percent!);
          if (np === x.price_pesewas) { skip(x, "NO_CHANGE", `${x.name} stays at GH₵${pesewasToGhs(x.price_pesewas)} (the change is too small).`); continue; }
          await m.query(`UPDATE meals SET price_pesewas = $2 WHERE id = $1`, [x.id, np]); break;
        }
        case "SET_STOCK": await applyStockChange(m, x.id, input.stockQuantity!); break;
        case "STOP_STOCK": await applyStockChange(m, x.id, null); break;
      }
      done.push(x.id);
    }
    if (done.length === 0 && skipped.length === 0) throw Errors.invalidState("There are no meals to change");
    if (done.length) await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.MENU, action: AuditAction.MEALS_BULK_EDITED, entityType: "meals", entityId: done[0],
      summary: `${input.action} on ${done.length} meal${done.length === 1 ? "" : "s"}`, newValues: { action: input.action, count: done.length, percent: input.percent ?? null, stockQuantity: input.stockQuantity ?? null }, meta }, m);
  });
  return { action: input.action, changed: done.length, changedMealIds: done, skipped };
}
