import { SettingChangeService } from "@/modules/platform-setting/setting-change.service";
import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qs, qsDateTime, qsUuid } from "@/lib/validation/validator";
import { VendorService } from "@/modules/vendor/vendor.service";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import { ghsToPesewas } from "@/lib/money/money";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import type { AuthedContext } from "@/middleware/routes";
import { AdminStaffService, AdminUserService, AdminVendorService, AuditService, CatalogService } from "./admin.service";

const USER_STATUS = { PENDING_VERIFICATION: "PENDING_VERIFICATION", PENDING_ACTIVATION: "PENDING_ACTIVATION", ACTIVE: "ACTIVE", DEACTIVATED: "DEACTIVATED" };
const USER_KIND = { customer: "customer", vendor: "vendor", admin: "admin" } as const;
const VENDOR_STATUS = { PENDING_REVIEW: "PENDING_REVIEW", CHANGES_REQUESTED: "CHANGES_REQUESTED", VERIFIED: "VERIFIED", REJECTED: "REJECTED", SUSPENDED: "SUSPENDED" };
const PAYOUT_STATUS = { NOT_SET: "NOT_SET", PENDING: "PENDING", ACTIVE: "ACTIVE", FAILED: "FAILED" };
const pick = <E extends Record<string, string>>(q: URLSearchParams, key: string, e: E) => { const v = q.get(key); return v && Object.values(e).includes(v) ? (v as E[keyof E]) : undefined; };

function vendorDecision(decision: "approve" | "reject" | "request_changes" | "suspend" | "reactivate", noteRequired: boolean, message: string) {
  return async (ctx: AuthedContext) => {
    const v = new Validator(await ctx.optionalBody());
    const note = v.string("note", { required: noteRequired, max: 500, nullable: !noteRequired, format: "sentence" }) ?? null;
    v.done();
    return respond.updated(await AdminVendorService.review(ctx.actor, ctx.id(), decision, note, ctx.meta), message);
  };
}

function readCategory(v: Validator, required: boolean) {
  return {
    name: v.string("name", { required: true, min: 2, max: 60, format: "title" }) as string,
    description: v.string("description", { max: 300, nullable: true, format: "sentence" }),
    sortOrder: v.int("sortOrder", { min: 0, max: 10000 }),
    isActive: required ? undefined : v.boolean("isActive"),
  };
}

function readPromotion(v: Validator) {
  const kind = v.enumValue("kind", { FEATURED_MEAL: "FEATURED_MEAL", FEATURED_VENDOR: "FEATURED_VENDOR" }, { required: true });
  const out = {
    kind,
    mealId: kind === "FEATURED_MEAL" ? v.uuid("mealId", { required: true }) : null,
    vendorId: kind === "FEATURED_VENDOR" ? v.uuid("vendorId", { required: true }) : null,
    label: v.enumValue("label", { PICKED_BY_CHOOLINK: "PICKED_BY_CHOOLINK", SPONSORED: "SPONSORED" }) ?? "PICKED_BY_CHOOLINK",
    startsAt: v.dateTime("startsAt", { nullable: true }),
    endsAt: v.dateTime("endsAt", { nullable: true }),
    sortOrder: v.int("sortOrder", { min: 0, max: 10000 }),
    isActive: v.boolean("isActive"),
  };
  if (out.startsAt && out.endsAt && out.endsAt <= out.startsAt) v.fail("endsAt", "endsAt must be after startsAt");
  return out;
}

export const AdminController = {
  // ── accounts ──
  async listUsers(ctx: AuthedContext) {
    const { items, meta } = await AdminUserService.list({ ...paginationFrom(ctx.query), search: qs(ctx.query, "search", 100), status: pick(ctx.query, "status", USER_STATUS), kind: pick(ctx.query, "kind", USER_KIND) });
    return respond.list(items, meta);
  },
  async getUser(ctx: AuthedContext) { return respond.ok(await AdminUserService.get(ctx.id())); },
  async deactivateUser(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const reason = v.string("reason", { required: true, min: 3, max: 300, format: "sentence" });
    v.done();
    return respond.updated(await AdminUserService.setActive(ctx.actor, ctx.id(), false, reason, ctx.meta), "Account deactivated and signed out everywhere");
  },
  async reactivateUser(ctx: AuthedContext) { return respond.updated(await AdminUserService.setActive(ctx.actor, ctx.id(), true, null, ctx.meta), "Account reactivated"); },

  // ── administrators ──
  async roles(ctx: AuthedContext) { void ctx; return respond.ok(await AdminStaffService.roles()); },
  async permissions(ctx: AuthedContext) { void ctx; return respond.ok(await AdminStaffService.permissions()); },
  async createAdmin(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const input = {
      firstName: v.string("firstName", { required: true, max: 60, format: "personName" }),
      lastName: v.string("lastName", { required: true, max: 60, format: "personName" }),
      email: v.email("email", { required: true }),
      phone: v.phone("phone", { nullable: true }) ?? null,
      roleIds: v.uuidArray("roleIds", { required: true, min: 1, max: 10 }) as string[],
    };
    v.done();
    return respond.created(await AdminStaffService.create(ctx.actor, input, ctx.meta), "Administrator invited. An activation link was emailed to them.");
  },
  async resendActivation(ctx: AuthedContext) {
    ctx.limit(RateRules.INVITE, ctx.id());
    await AdminStaffService.resendActivation(ctx.actor, ctx.id(), ctx.meta);
    return respond.ok(undefined, "A new activation link was emailed");
  },
  async setRoles(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const roleIds = v.uuidArray("roleIds", { required: true, min: 0, max: 10 }) as string[];
    v.done();
    return respond.updated(await AdminStaffService.setRoles(ctx.actor, ctx.id(), roleIds, ctx.meta), "Roles updated");
  },

  // ── vendors ──
  async listVendors(ctx: AuthedContext) {
    const { items, meta } = await AdminVendorService.list({ ...paginationFrom(ctx.query), status: pick(ctx.query, "status", VENDOR_STATUS), payoutStatus: pick(ctx.query, "payoutStatus", PAYOUT_STATUS), search: qs(ctx.query, "search", 100) });
    return respond.list(items, meta);
  },
  async getVendor(ctx: AuthedContext) { return respond.ok(await AdminVendorService.get(ctx.id())); },
  approveVendor: vendorDecision("approve", false, "Vendor approved"),
  rejectVendor: vendorDecision("reject", true, "Application rejected"),
  requestVendorChanges: vendorDecision("request_changes", true, "Changes requested from the vendor"),
  suspendVendor: vendorDecision("suspend", true, "Vendor suspended"),
  reactivateVendor: vendorDecision("reactivate", false, "Vendor reactivated"),
  async retryPayout(ctx: AuthedContext) { return respond.updated(await AdminVendorService.retryPayout(ctx.actor, ctx.id(), ctx.meta)); },
  async setCommission(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    // A percentage, as people say it: 8 = 8%, 7.5 = 7.5%. null = use the platform rate.
    const ratePercent = v.number("ratePercent", { required: true, nullable: true, min: 0, max: 50 }) ?? null;
    if (ratePercent !== null && Math.abs(ratePercent * 100 - Math.round(ratePercent * 100)) > 1e-6) v.fail("ratePercent", "ratePercent can have at most 2 decimals");
    v.done();
    return respond.updated(await AdminVendorService.setCommission(ctx.actor, ctx.id(), ratePercent, ctx.meta),
      ratePercent === null ? "The vendor now uses the platform commission rate" : `Commission set to ${ratePercent}% for this vendor's new orders`);
  },
  /** Approve (the new account goes live with Paystack) or reject a vendor's pending payout account change. */
  async decidePayoutChange(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const approve = v.boolean("approve", { required: true });
    const note = v.string("note", { max: 300, nullable: true, format: "sentence", required: approve === false });
    v.done();
    return respond.ok(await VendorService.decidePendingPayout(ctx.actor.userId, ctx.id(), approve!, note ?? null, ctx.meta), approve ? "Payout change approved" : "Payout change rejected");
  },
  /** Stop (blocked: true, with a reason) or allow again new-order SMS for one store. In-app and push alerts are not affected. */
  async setVendorOrderSms(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const blocked = v.boolean("blocked", { required: true });
    const reason = v.string("reason", { max: 300, nullable: true, format: "sentence", required: blocked === true });
    v.done();
    return respond.ok(await VendorService.adminSetOrderSmsBlock(ctx.actor.userId, ctx.id(), blocked!, blocked ? reason ?? null : null, ctx.meta),
      blocked ? "New-order SMS stopped for this store" : "New-order SMS allowed again for this store");
  },
  async waiveDebt(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const amount = v.money("amountGhs", { required: false });
    const reason = v.string("reason", { required: true, min: 5, max: 250, format: "sentence" });
    v.done();
    const pesewas = amount === undefined || amount === null ? null : ghsToPesewas(amount);
    if (pesewas !== null && pesewas <= 0) throw Errors.validation([{ field: "amountGhs", message: "amountGhs must be more than 0" }]);
    return respond.ok(await AdminVendorService.waiveDebt(ctx.actor, ctx.id(), pesewas, reason!, ctx.meta), "Debt waived");
  },
  async setTestVendor(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const isTest = v.boolean("isTestVendor", { required: true });
    v.done();
    return respond.ok(await AdminVendorService.setTestVendor(ctx.actor, ctx.id(), isTest!, ctx.meta), isTest ? "Marked as a test store" : "No longer a test store");
  },
  async recordRecoveryPayment(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const amount = v.money("amountGhs", { required: true });
    const note = v.string("note", { required: true, min: 3, max: 300, format: "sentence" });
    v.done();
    const pesewas = ghsToPesewas(amount);
    if (pesewas <= 0) throw Errors.validation([{ field: "amountGhs", message: "amountGhs must be more than 0" }]);
    return respond.ok(await AdminVendorService.recordRecoveryPayment(ctx.actor, ctx.id(), pesewas, note, ctx.meta), "Repayment recorded");
  },

  // ── catalogue ──
  async categories(ctx: AuthedContext) { void ctx; return respond.ok(await CatalogService.categories()); },
  async createCategory(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const input = readCategory(v, true); v.done();
    return respond.created(await CatalogService.saveCategory(ctx.actor, input));
  },
  async updateCategory(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const input = readCategory(v, false); v.done();
    return respond.updated(await CatalogService.saveCategory(ctx.actor, input, ctx.id()));
  },
  async categoryImage(ctx: AuthedContext) {
    ctx.limit(RateRules.UPLOAD);
    return respond.updated(await CatalogService.setCategoryImage(ctx.actor, ctx.id(), await readUploadedFile(await ctx.form(), "image")), "Image updated");
  },
  async promotions(ctx: AuthedContext) { void ctx; return respond.ok(await CatalogService.promotions()); },
  async createPromotion(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const input = readPromotion(v); v.done();
    return respond.created(await CatalogService.savePromotion(ctx.actor, input));
  },
  async updatePromotion(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const input = readPromotion(v); v.done();
    return respond.updated(await CatalogService.savePromotion(ctx.actor, input, ctx.id()));
  },
  async deletePromotion(ctx: AuthedContext) { await CatalogService.deletePromotion(ctx.actor, ctx.id()); return respond.deleted("Promotion removed"); },

  // ── settings & audit ──
  async settings(ctx: AuthedContext) { void ctx; return respond.ok(await PlatformSettingService.list()); },
  async updateSetting(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    if (!v.has("value")) v.fail("value", "value is required");
    v.done();
    const key = ctx.params.key ?? "";
    const r = await SettingChangeService.submit(ctx.actor, key, v.raw("value"), ctx.meta);
    return respond.updated(r, r.pending ? "Waiting for a second super administrator to approve it" : "Setting saved");
  },
  async settingChanges(ctx: AuthedContext) { void ctx; return respond.ok(await SettingChangeService.list()); },
  async approveSettingChange(ctx: AuthedContext) { return respond.updated(await SettingChangeService.decide(ctx.actor, ctx.id(), "APPROVE", undefined, ctx.meta), "Change approved and applied"); },
  async rejectSettingChange(ctx: AuthedContext) {
    const v = new Validator(await ctx.body()); const note = v.string("note", { required: true, min: 3, max: 300, collapse: true }); v.done();
    return respond.updated(await SettingChangeService.decide(ctx.actor, ctx.id(), "REJECT", note, ctx.meta), "Change rejected");
  },
  async cancelSettingChange(ctx: AuthedContext) { return respond.updated(await SettingChangeService.decide(ctx.actor, ctx.id(), "CANCEL", undefined, ctx.meta), "Request withdrawn"); },
  async auditLogs(ctx: AuthedContext) {
    const q = ctx.query;
    const { items, meta } = await AuditService.list({
      ...paginationFrom(q), action: qs(q, "action", 80), category: qs(q, "category", 30), actorUserId: qsUuid(q, "actorUserId"), vendorId: qsUuid(q, "vendorId"),
      entityType: qs(q, "entityType", 40), entityId: qsUuid(q, "entityId"), from: qsDateTime(q, "from"), to: qsDateTime(q, "to"),
    });
    return respond.list(items, meta);
  },
  async auditLog(ctx: AuthedContext) { return respond.ok(await AuditService.get(ctx.id())); },
};
