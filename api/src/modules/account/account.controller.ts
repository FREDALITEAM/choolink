import { respond } from "@/lib/http/response";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, type StringOpts } from "@/lib/validation/validator";
import { readUploadedFile } from "@/lib/storage/imageUpload";
import type { AuthedContext } from "@/middleware/routes";
import { AccountService, type AddressInput } from "./account.service";

const MAP_URL: StringOpts = { max: 500, nullable: true, pattern: /^https:\/\/\S+$/i, patternMessage: "mapUrl must be an https link (for example a Google Maps share link)" };

export function readAddress(v: Validator): AddressInput {
  const label = v.string("label", { required: true, max: 40, format: "label" });
  const town = v.string("town", { max: 80, nullable: true, format: "label" });
  const area = v.string("area", { required: true, max: 100, format: "label" });
  const landmark = v.string("landmark", { max: 150, nullable: true, format: "sentence" });
  const directions = v.string("directions", { max: 500, nullable: true, format: "sentence" });
  const mapUrl = v.string("mapUrl", MAP_URL);
  const latitude = readCoord(v, "latitude", 4.5, 11.3);
  const longitude = readCoord(v, "longitude", -3.4, 1.3);
  const recipientPhone = v.phone("recipientPhone", { nullable: true });
  const isDefault = v.boolean("isDefault");
  return { label, town, area, landmark, directions, mapUrl, latitude, longitude, recipientPhone, isDefault };
}

/** Coordinates inside Ghana's bounding box (with margin). */
export function readCoord(v: Validator, key: string, min: number, max: number): number | null | undefined {
  const n = v.number(key, { min, max, nullable: true });
  return typeof n === "number" ? Math.round(n * 1e6) / 1e6 : n;
}

export const AccountController = {
  async updateProfile(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const firstName = v.string("firstName", { max: 60, format: "personName" });
    const lastName = v.string("lastName", { max: 60, format: "personName" });
    const email = v.email("email", { nullable: true });
    const communityDisplayName = v.string("communityDisplayName", { max: 40, nullable: true, collapse: true });
    v.done();
    return respond.updated(await AccountService.updateProfile(ctx.actor, { firstName, lastName, email, communityDisplayName }, ctx.meta));
  },
  async uploadAvatar(ctx: AuthedContext) {
    ctx.limit(RateRules.UPLOAD);
    const file = await readUploadedFile(await ctx.form(), "image");
    return respond.updated(await AccountService.setAvatar(ctx.actor, file), "Photo updated");
  },
  async removeAvatar(ctx: AuthedContext) {
    await AccountService.removeAvatar(ctx.actor);
    return respond.ok(undefined, "Photo removed");
  },
  async requestPhoneChange(ctx: AuthedContext) {
    ctx.limit(RateRules.OTP_SEND_PHONE);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    const currentPassword = v.string("currentPassword", { required: true, max: 200 });
    v.done();
    return respond.ok(await AccountService.requestPhoneChange(ctx.actor, phone!, currentPassword!), "We sent a code to the new number.");
  },
  async confirmPhoneChange(ctx: AuthedContext) {
    ctx.limit(RateRules.OTP_VERIFY);
    const v = new Validator(await ctx.body());
    const code = v.string("code", { required: true, max: 6 });
    v.done();
    return respond.updated(await AccountService.confirmPhoneChange(ctx.actor, code, ctx.meta), "Phone number changed");
  },
  async listAddresses(ctx: AuthedContext) { return respond.ok(await AccountService.listAddresses(ctx.actor)); },
  async createAddress(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const input = readAddress(v);
    v.done();
    return respond.created(await AccountService.saveAddress(ctx.actor, input));
  },
  async updateAddress(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const input = readAddress(v);
    v.done();
    return respond.updated(await AccountService.saveAddress(ctx.actor, input, ctx.id()));
  },
  async deleteAddress(ctx: AuthedContext) {
    await AccountService.deleteAddress(ctx.actor, ctx.id());
    return respond.deleted("Address removed");
  },
};
