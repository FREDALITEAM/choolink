import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qsBool } from "@/lib/validation/validator";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import { ghsToPesewas } from "@/lib/money/money";
import type { VendorContext } from "@/middleware/routes";
import { MenuService, type MealInput } from "./menu.service";

function readMeal(body: Record<string, unknown>, creating: boolean): MealInput {
  const v = new Validator(body);
  const name = v.string("name", { required: creating, min: 2, max: 100, format: "title" });
  const description = v.string("description", { max: 1000, nullable: true, format: "sentence" });
  const categoryId = v.uuid("categoryId", { nullable: true });
  const price = v.money("priceGhs", { required: creating });
  const prepMinutes = v.int("prepMinutes", { min: 1, max: 240, nullable: true });
  const sortOrder = v.int("sortOrder", { min: 0, max: 10000 });
  const isAvailable = v.boolean("isAvailable");
  v.done();
  const out: MealInput = { name, description, categoryId, prepMinutes, sortOrder, isAvailable };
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
      const eprice = ev.money("priceGhs", { required: true });
      const maxQuantity = ev.int("maxQuantity", { min: 1, max: 10 });
      const eAvail = ev.boolean("isAvailable");
      ev.done();
      return { id, name: ename, pricePesewas: ghsToPesewas(eprice as string), maxQuantity, isAvailable: eAvail, sortOrder: i };
    });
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
};
