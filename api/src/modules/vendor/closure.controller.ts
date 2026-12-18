import { respond } from "@/lib/http/response";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator } from "@/lib/validation/validator";
import type { VendorContext } from "@/middleware/routes";
import { ClosureService } from "./closure.service";

export const ClosureController = {
  async list(ctx: VendorContext) { return respond.ok(await ClosureService.list(ctx.actor), "Closures"); },
  async create(ctx: VendorContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const startsOn = v.dateOnly("startsOn", { required: true })!;
    const endsOn = v.dateOnly("endsOn", { required: true })!;
    const reason = v.string("reason", { max: 120, nullable: true, format: "sentence" });
    v.done();
    return respond.created(await ClosureService.create(ctx.actor, { startsOn, endsOn, reason }, ctx.meta), "Closure added");
  },
  async remove(ctx: VendorContext) { ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId); return respond.updated(await ClosureService.remove(ctx.actor, ctx.id(), ctx.meta), "Closure removed"); },
};
