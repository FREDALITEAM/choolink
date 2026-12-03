import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator } from "@/lib/validation/validator";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import { normalizeDigitalAddress, normalizeRegion } from "@/lib/geo/ghana";
import { ghsToPesewas } from "@/lib/money/money";
import type { AuthedContext, VendorContext } from "@/middleware/routes";
import { readCoord } from "@/modules/account/account.controller";
import { VendorDebtService } from "./vendorDebt.service";
import { VendorService, type PayoutInput, type VendorProfileInput } from "./vendor.service";

const GHANA_CARD = /^GHA-?\d{9}-?\d$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Reads storefront fields. `required` is true for a new application. */
function readProfile(v: Validator, required: boolean): VendorProfileInput {
  const out: VendorProfileInput = {
    name: v.string("name", { required, min: 2, max: 100, format: "title" }),
    description: v.string("description", { max: 1000, nullable: true, format: "sentence" }),
    phone: v.phone("phone", { required }),
    email: v.email("email", { nullable: true }),
    town: v.string("town", { required, max: 80, format: "label" }),
    area: v.string("area", { required, max: 100, format: "label" }),
    landmark: v.string("landmark", { max: 150, nullable: true, format: "sentence" }),
    addressLine: v.string("addressLine", { max: 200, nullable: true, format: "sentence" }),
    latitude: readCoord(v, "latitude", 4.5, 11.3),
    longitude: readCoord(v, "longitude", -3.4, 1.3),
    pickupEnabled: v.boolean("pickupEnabled"),
    deliveryEnabled: v.boolean("deliveryEnabled"),
    pickupInstructions: v.string("pickupInstructions", { max: 500, nullable: true, format: "sentence" }),
    avgPrepMinutes: v.int("avgPrepMinutes", { min: 1, max: 240 }),
  };
  const region = v.string("region", { required, max: 40 });
  if (region !== undefined) {
    const r = normalizeRegion(region);
    if (!r) v.fail("region", "region must be one of the 16 regions of Ghana"); else out.region = r;
  }
  const da = v.string("digitalAddress", { max: 20, nullable: true });
  if (da) {
    const n = normalizeDigitalAddress(da);
    if (!n) v.fail("digitalAddress", "digitalAddress must be a GhanaPostGPS address such as GA-184-5432"); else out.digitalAddress = n;
  } else if (da === null) out.digitalAddress = null;
  return out;
}

function readPayout(v: Validator): PayoutInput {
  const method = v.enumValue("method", { MOBILE_MONEY: "MOBILE_MONEY", BANK: "BANK" }, { required: true });
  const bankCode = v.string("bankCode", { required: true, max: 30 });
  const bankName = v.string("bankName", { required: true, max: 100 });
  const accountNumber = v.string("accountNumber", { required: true, max: 30, pattern: /^\d{6,20}$/, patternMessage: "accountNumber must be 6 to 20 digits (for Mobile Money: the wallet number, e.g. 0241234567)" });
  const accountName = v.string("accountName", { required: true, max: 120, format: "personName" });
  return { method, bankCode, bankName, accountNumber, accountName };
}

const money = (v: Validator, key: string, required = false) => {
  const s = v.money(key, { required });
  return s === undefined ? undefined : ghsToPesewas(s as string);
};

export const VendorController = {
  async apply(ctx: AuthedContext) {
    const body = await ctx.body();
    const v = new Validator(body);
    const profile = readProfile(v, true);
    const ownerFullName = v.string("ownerFullName", { required: true, max: 120, format: "personName" });
    const ghanaCardNumber = v.string("ghanaCardNumber", { required: true, max: 20, pattern: GHANA_CARD, patternMessage: "ghanaCardNumber must look like GHA-123456789-0" });
    const businessRegistrationNumber = v.string("businessRegistrationNumber", { max: 40, nullable: true });
    const payout = v.has("payout") ? readPayout(v.nested("payout")) : undefined;
    const acceptRefundPolicy = v.boolean("acceptRefundPolicy", { required: true });
    const refundPolicyVersion = v.int("refundPolicyVersion", { required: true, min: 1, max: 100000 });
    if (acceptRefundPolicy === false) v.fail("acceptRefundPolicy", "You must read and accept the ChooLink vendor refund policy to apply");
    v.done();
    const res = await VendorService.apply(ctx.actor, { ...profile, ownerFullName, ghanaCardNumber, businessRegistrationNumber, payout, refundPolicyVersion: refundPolicyVersion! }, ctx.meta);
    return respond.created(res, "Application received. You can set up your menu while ChooLink reviews it.");
  },

  async getMine(ctx: VendorContext) { return respond.ok(await VendorService.getMine(ctx.actor.vendor.vendorId)); },

  async updateProfile(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const input = readProfile(v, false);
    v.done();
    return respond.updated(await VendorService.updateProfile(ctx.actor, input, ctx.meta));
  },

  /** New-order SMS preference and what will actually be sent (in-app and push are always on). */
  async notificationSettings(ctx: VendorContext) { return respond.ok(await VendorService.orderSmsStatus(ctx.actor.vendor.vendorId)); },
  async updateNotificationSettings(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const newOrderSms = v.boolean("newOrderSms", { required: true });
    v.done();
    return respond.ok(await VendorService.setOrderSms(ctx.actor, newOrderSms!, ctx.meta), newOrderSms ? "SMS for new orders is on" : "SMS for new orders is off");
  },

  /** What the store owes ChooLink after refunds, the repayment date, whether it is paused for it, and how to pay. */
  async balance(ctx: VendorContext) { return respond.ok(await VendorDebtService.status(ctx.actor.vendor.vendorId)); },

  /** Body optional: { acceptRefundPolicy: true, refundPolicyVersion } when the owner still has to accept the current refund policy. */
  async resubmit(ctx: VendorContext) {
    const v = new Validator(await ctx.optionalBody());
    const accept = v.boolean("acceptRefundPolicy");
    const version = v.int("refundPolicyVersion", { min: 1, max: 100000, required: accept === true });
    if (accept === false) v.fail("acceptRefundPolicy", "You must accept the ChooLink vendor refund policy to send your application");
    v.done();
    return respond.ok(await VendorService.resubmit(ctx.actor, ctx.meta, accept ? version : undefined), "Sent back for review");
  },

  async setAvailability(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const manualStatus = v.enumValue("manualStatus", { AUTO: "AUTO", OPEN: "OPEN", CLOSED: "CLOSED" });
    const acceptingOrders = v.boolean("acceptingOrders");
    v.done();
    return respond.updated(await VendorService.setAvailability(ctx.actor, { manualStatus, acceptingOrders }, ctx.meta));
  },

  async setHours(ctx: VendorContext) {
    const body = await ctx.body();
    const list = body.hours;
    if (!Array.isArray(list) || list.length > 28) throw Errors.validation([{ field: "hours", message: "hours must be a list of at most 28 { dayOfWeek, opensAt, closesAt } entries" }]);
    const ranges = list.map((item, i) => {
      if (!item || typeof item !== "object") throw Errors.validation([{ field: `hours[${i}]`, message: "must be an object" }]);
      const v = new Validator(item as Record<string, unknown>, `hours[${i}].`);
      const dayOfWeek = v.int("dayOfWeek", { required: true, min: 0, max: 6 });
      const opensAt = v.string("opensAt", { required: true, pattern: TIME, patternMessage: "opensAt must be HH:MM (24-hour)" });
      const closesAt = v.string("closesAt", { required: true, pattern: TIME, patternMessage: "closesAt must be HH:MM (24-hour)" });
      v.done();
      return { dayOfWeek, opensAt, closesAt };
    });
    return respond.updated(await VendorService.setHours(ctx.actor, ranges));
  },

  async createZone(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const name = v.string("name", { required: true, max: 80, format: "label" });
    const description = v.string("description", { max: 300, nullable: true, format: "sentence" });
    const feePesewas = money(v, "feeGhs", true)!;
    const minOrderPesewas = money(v, "minOrderGhs");
    const sortOrder = v.int("sortOrder", { min: 0, max: 1000 });
    v.done();
    return respond.created(await VendorService.saveZone(ctx.actor, { name, description, feePesewas, minOrderPesewas, sortOrder }));
  },
  async updateZone(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const name = v.string("name", { required: true, max: 80, format: "label" });
    const description = v.string("description", { max: 300, nullable: true, format: "sentence" });
    const feePesewas = money(v, "feeGhs", true)!;
    const minOrderPesewas = money(v, "minOrderGhs");
    const isActive = v.boolean("isActive");
    const sortOrder = v.int("sortOrder", { min: 0, max: 1000 });
    v.done();
    return respond.updated(await VendorService.saveZone(ctx.actor, { name, description, feePesewas, minOrderPesewas, isActive, sortOrder }, ctx.id()));
  },
  async removeZone(ctx: VendorContext) {
    await VendorService.removeZone(ctx.actor, ctx.id());
    return respond.ok(undefined, "Delivery zone switched off");
  },

  /** The logo also serves as the owner's profile picture (vendor owners have no personal photo). */
  async uploadLogo(ctx: VendorContext) {
    ctx.limit(RateRules.UPLOAD);
    return respond.updated(await VendorService.setImage(ctx.actor, "logo", await readUploadedFile(await ctx.form(), "image"), ctx.meta), "Logo updated. It is also your profile picture.");
  },
  async removeLogo(ctx: VendorContext) { await VendorService.removeImage(ctx.actor, "logo"); return respond.ok(undefined, "Logo removed"); },
  async uploadCover(ctx: VendorContext) {
    ctx.limit(RateRules.UPLOAD);
    return respond.updated(await VendorService.setImage(ctx.actor, "cover", await readUploadedFile(await ctx.form(), "image"), ctx.meta), "Cover photo updated");
  },
  async removeCover(ctx: VendorContext) { await VendorService.removeImage(ctx.actor, "cover"); return respond.ok(undefined, "Cover photo removed"); },

  /** Any signed-in user: applicants need the list before they are a vendor. */
  async payoutBanks(ctx: AuthedContext) { void ctx; return respond.ok(await VendorService.payoutBanks()); },
  /** Body: the payout fields + currentPassword. Changing a live account creates a change for ChooLink to review. */
  async setPayout(ctx: VendorContext) {
    const v = new Validator(await ctx.body());
    const currentPassword = v.string("currentPassword", { required: true, max: 200 });
    const input = readPayout(v);
    v.done();
    const res = await VendorService.setPayout(ctx.actor, input, currentPassword!, ctx.meta);
    return respond.updated(res, res.payout.pendingChange ? "New payout account submitted. ChooLink will check it before payouts go there." : "Payout details saved");
  },
  async cancelPendingPayout(ctx: VendorContext) {
    return respond.ok(await VendorService.cancelPendingPayout(ctx.actor, ctx.meta), "Payout change withdrawn");
  },

  async listStaff(ctx: VendorContext) { return respond.ok(await VendorService.listStaff(ctx.actor)); },
  async addStaff(ctx: VendorContext) {
    ctx.limit(RateRules.INVITE);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    v.done();
    return respond.ok(await VendorService.addStaff(ctx.actor, phone, ctx.meta), "Invitation sent. They join once they accept.");
  },
  async cancelStaffInvite(ctx: VendorContext) { return respond.ok(await VendorService.cancelInvite(ctx.actor, ctx.id()), "Invitation cancelled"); },
  /** For the invited person (any signed-in user). */
  async myStaffInvites(ctx: AuthedContext) { return respond.ok(await VendorService.myInvites(ctx.actor)); },
  async acceptStaffInvite(ctx: AuthedContext) { return respond.ok(await VendorService.answerInvite(ctx.actor, ctx.id(), true, ctx.meta), "You joined the store"); },
  async declineStaffInvite(ctx: AuthedContext) { return respond.ok(await VendorService.answerInvite(ctx.actor, ctx.id(), false, ctx.meta), "Invitation declined"); },
  async removeStaff(ctx: VendorContext) {
    await VendorService.removeStaff(ctx.actor, ctx.id(), ctx.meta);
    return respond.ok(undefined, "Staff member removed");
  },
};
