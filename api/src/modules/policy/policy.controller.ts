import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { getDataSource } from "@/database/data-source";
import { Validator } from "@/lib/validation/validator";
import type { AuthedContext, PublicContext, VendorContext } from "@/middleware/routes";
import { PolicyKind, PolicyService } from "./policy.service";

export const PolicyController = {
  /** Public: the current vendor refund policy, shown on the application form and to anyone curious (before sign-in too). */
  async vendorRefundPolicy(ctx: PublicContext) {
    void ctx;
    return respond.ok(await PolicyService.currentDto(PolicyKind.VENDOR_REFUND_POLICY));
  },

  /** Public: an earlier version (vendors can see exactly what they accepted). */
  async vendorRefundPolicyVersion(ctx: PublicContext) {
    const version = Number(ctx.params.version);
    if (!Number.isInteger(version) || version < 1 || version > 100000) throw Errors.badId("version");
    return respond.ok(await PolicyService.version(PolicyKind.VENDOR_REFUND_POLICY, version));
  },

  /** Vendor owner accepts the current version (after an update, or for an application sent before the policy existed). */
  async vendorAccept(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const accepted = v.boolean("acceptRefundPolicy", { required: true });
    const version = v.int("refundPolicyVersion", { required: true, min: 1, max: 100000 });
    v.done();
    if (accepted !== true) throw Errors.validation([{ field: "acceptRefundPolicy", message: "Tick the box to accept the refund policy" }]);
    const db = await getDataSource();
    await db.transaction((m) => PolicyService.acceptVendorRefundPolicy(m, { vendorId: ctx.actor.vendor.vendorId, userId: ctx.actor.userId, version: version!, meta: ctx.meta }));
    const row = (await db.query(`SELECT refund_policy_version, refund_policy_accepted_at FROM vendors WHERE id = $1`, [ctx.actor.vendor.vendorId]))[0];
    return respond.ok(await PolicyService.vendorStatus(null, row), "Refund policy accepted");
  },

  async adminHistory(ctx: AuthedContext) {
    void ctx;
    return respond.ok(await PolicyService.history(PolicyKind.VENDOR_REFUND_POLICY));
  },

  /** Administrator publishes a new version (never edits an old one). */
  async adminPublish(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const title = v.string("title", { required: true, min: 5, max: 150, format: "sentence" });
    const summary = v.string("summary", { required: true, min: 20, max: 500, format: "sentence" });
    const body = v.string("body", { required: true, min: 200, max: 30000 });
    v.done();
    return respond.created(await PolicyService.publish(PolicyKind.VENDOR_REFUND_POLICY, { title: title!, summary: summary!, body: body! }, ctx.actor.userId, ctx.meta),
      "New version published. Vendors were asked to accept it.");
  },
};
