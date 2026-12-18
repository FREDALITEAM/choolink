import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qsBool } from "@/lib/validation/validator";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import { ghsToPesewas } from "@/lib/money/money";
import type { VendorContext } from "@/middleware/routes";
import { bulkEditMeals, BULK_ACTIONS, type BulkAction } from "./bulk";
import { MenuService, MAX_EXTRA_OPTIONS, validateExtras, type ExtraInput, type MealInput } from "./menu.service";

function readMeal(body: Record<string, unknown>, creating: boolean): MealInput {
  const v = new Validator(body);
  const name = v.string("name", { required: creating, min: 2, max: 100, format: "title" });
  const description = v.string("description", { max: 1000, nullable: true, format: "sentence" });
  const categoryId = v.uuid("categoryId", { nullable: true });
  const price = v.money("priceGhs", { required: creating });
  const prepMinutes = v.int("prepMinutes", { min: 1, max: 240, nullable: true });
  const sortOrder = v.int("sortOrder", { min: 0, max: 10000 });
  const isAvailable = v.boolean("isAvailable");
  const stockQuantity = v.int("stockQuantity", { min: 0, max: 100000, nullable: true });
  v.done();
  const out: MealInput = { name, description, categoryId, prepMinutes, sortOrder, isAvailable };
  if (stockQuantity !== undefined) out.stockQuantity = stockQuantity;
  if (price !== undefined) {
    out.pricePesewas = ghsToPesewas(price as string);
    if (out.pricePesewas <= 0) throw Errors.validation([{ field: "priceGhs", message: "priceGhs must be more than 0" }]);
  }
  if (body.extras !== undefined) {
    if (!Array.isArray(body.extras) || body.extras.length > 30) throw Errors.validation([{ field: "extras", message: "extras must be a list of at most 30 items" }]);
    out.extras = body.extras.map((e, i) => {
      if (!e || typeof e !== "object") throw Errors.validation([{ field: `extras[${i}]`, message: "must be an object" }]);
      const ev = new Validator(e as Record<string, unknown>, `extras[${i}].`);
      const id = ev.uuid("id");
      const ename = ev.string("name", { required: true, max: 60, format: "title" });
      const eprice = ev.money("priceGhs");
      const maxQuantity = ev.int("maxQuantity", { min: 1, max: 10 });
      const eAvail = ev.boolean("isAvailable");
      ev.done();
      const raw = (e as { options?: unknown }).options;
      const extra: ExtraInput = { id, name: ename, maxQuantity, isAvailable: eAvail, sortOrder: i };
      if (eprice !== undefined) extra.pricePesewas = ghsToPesewas(eprice as string);
      if (raw !== undefined) {
        if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_EXTRA_OPTIONS) throw Errors.validation([{ field: `extras[${i}].options`, message: `options must be a list of 1 to ${MAX_EXTRA_OPTIONS} prices` }]);
        extra.options = raw.map((o, j) => {
          if (!o || typeof o !== "object") throw Errors.validation([{ field: `extras[${i}].options[${j}]`, message: "must be an object" }]);
          const ov = new Validator(o as Record<string, unknown>, `extras[${i}].options[${j}].`);
          const oid = ov.uuid("id");
          const label = ov.string("label", { max: 40, nullable: true, format: "title" });
          const price = ov.money("priceGhs", { required: true });
          const oAvail = ov.boolean("isAvailable");
          ov.done();
          return { id: oid, label: label ?? null, pricePesewas: ghsToPesewas(price as string), isAvailable: oAvail, sortOrder: j };
        });
      }
      return extra;
    });
    validateExtras(out.extras);
  }
  return out;
}

export const MenuController = {
  async list(ctx: VendorContext) { return respond.ok(await MenuService.list(ctx.actor, { includeArchived: qsBool(ctx.query, "includeArchived") })); },
  async get(ctx: VendorContext) { return respond.ok(await MenuService.get(ctx.actor, ctx.id())); },
  async create(ctx: VendorContext) { return respond.created(await MenuService.create(ctx.actor, readMeal(await ctx.body(), true), ctx.meta), "Meal added"); },
  async update(ctx: VendorContext) { return respond.updated(await MenuService.update(ctx.actor, ctx.id(), readMeal(await ctx.body(), false), ctx.meta)); },
  async setAvailability(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const isAvailable = v.boolean("isAvailable", { required: true });
    v.done();
    return respond.updated(await MenuService.setAvailability(ctx.actor, ctx.id(), isAvailable), isAvailable ? "Meal is available" : "Meal marked sold out");
  },
  async setExtraAvailability(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const isAvailable = v.boolean("isAvailable", { required: true });
    v.done();
    return respond.updated(await MenuService.setExtraAvailability(ctx.actor, ctx.id(), ctx.id("extraId"), isAvailable));
  },
  async setOptionAvailability(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const isAvailable = v.boolean("isAvailable", { required: true });
    v.done();
    return respond.updated(await MenuService.setOptionAvailability(ctx.actor, ctx.id(), ctx.id("extraId"), ctx.id("optionId"), isAvailable));
  },
  async archive(ctx: VendorContext) { return respond.updated(await MenuService.archive(ctx.actor, ctx.id(), true, ctx.meta), "Meal archived"); },
  async restore(ctx: VendorContext) { return respond.updated(await MenuService.archive(ctx.actor, ctx.id(), false, ctx.meta), "Meal restored"); },
  async addImage(ctx: VendorContext) {
    ctx.limit(RateRules.UPLOAD);
    return respond.created(await MenuService.addImage(ctx.actor, ctx.id(), await readUploadedFile(await ctx.form(), "image")), "Photo added");
  },
  async removeImage(ctx: VendorContext) { return respond.updated(await MenuService.removeImage(ctx.actor, ctx.id(), ctx.id("imageId")), "Photo removed"); },
  async reorderImages(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const imageIds = v.uuidArray("imageIds", { required: true, min: 1, max: 5 })!;
    v.done();
    return respond.updated(await MenuService.reorderImages(ctx.actor, ctx.id(), imageIds));
  },

  async bulk(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const mealIds = v.uuidArray("mealIds", { min: 1, max: 300 });
    const allMeals = v.boolean("allMeals");
    const action = v.enumValue("action", Object.fromEntries(BULK_ACTIONS.map((a) => [a, a])) as Record<BulkAction, BulkAction>, { required: true })!;
    const categoryId = v.uuid("categoryId", { nullable: true });
    const percent = v.int("percent", { min: -50, max: 100 });
    const stockQuantity = v.int("stockQuantity", { min: 0, max: 100000 });
    v.done();
    return respond.updated(await bulkEditMeals(ctx.actor, { mealIds, allMeals, action, categoryId, percent, stockQuantity }, ctx.meta), "Menu updated");
  },
};

