import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs } from "@/lib/validation/validator";
import { ghsToPesewas } from "@/lib/money/money";
import type { VendorContext } from "@/middleware/routes";
import { DealService, type DealInput } from "./deal.service";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DealController = {
  async create(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const body = await ctx.body();
    const v = new Validator(body);
    const mealIds = v.uuidArray("mealIds", { min: 1, max: 200 });
    const allMeals = v.boolean("allMeals");
    const price = v.money("dealPriceGhs");
    const percentOff = v.int("percentOff", { min: 1, max: 99 });
    const startsAt = v.dateTime("startsAt");
    const endsAt = v.dateTime("endsAt", { required: true })!;
    const dailyFrom = v.string("dailyFrom", { nullable: true, max: 5 });
    const dailyTo = v.string("dailyTo", { nullable: true, max: 5 });
    const maxPortions = v.int("maxPortions", { min: 1, max: 100000, nullable: true });
    v.done();
    const rawDays = (body as { days?: unknown }).days;
    let days: number[] | undefined;
    if (rawDays !== undefined) {
      if (!Array.isArray(rawDays) || rawDays.length > 7 || rawDays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw Errors.validation([{ field: "days", message: "days must be a list of numbers from 1 (Monday) to 7 (Sunday)" }]);
      days = rawDays as number[];
    }
    for (const [k, t] of [["dailyFrom", dailyFrom], ["dailyTo", dailyTo]] as const) if (t && !HHMM.test(t)) throw Errors.validation([{ field: k, message: `${k} must look like 14:00` }]);
    const input: DealInput = { mealIds, allMeals, startsAt, endsAt, days, dailyFrom, dailyTo, maxPortions };
    if (price !== undefined) input.dealPricePesewas = ghsToPesewas(price as string);
    if (percentOff !== undefined) input.percentOff = percentOff;
    return respond.created(await DealService.create(ctx.actor, input, ctx.meta), "Deal started");
  },
  async list(ctx: VendorContext) {
    const s = qs(ctx.query, "scope", 10);
    const scope = s === "past" || s === "all" ? s : "current";
    const r = await DealService.list(ctx.actor, { scope, ...paginationFrom(ctx.query) });
    return respond.ok(r.items, "Deals", { ...r.meta, enabled: r.enabled });
  },
  async stop(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const dealIds = v.uuidArray("dealIds", { min: 1, max: 200 });
    const groupId = v.uuid("groupId");
    const all = v.boolean("all");
    v.done();
    return respond.updated(await DealService.stop(ctx.actor, { dealIds, groupId, all: all === true ? true : undefined }, ctx.meta), "Deals stopped");
  },
};
