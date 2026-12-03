import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, EMAIL_RE } from "@/lib/validation/validator";
import { parseGhanaPhone } from "@/lib/phone/ghanaPhone";
import type { AuthedContext, PublicContext } from "@/middleware/routes";
import { AuthService } from "./auth.service";

/** "0241234567", "+233241234567" or "ama@example.com" -> which one it is, normalised. */
function parseIdentifier(raw: unknown): { phone?: string; email?: string } {
  if (typeof raw !== "string" || !raw.trim()) throw Errors.validation([{ field: "identifier", message: "identifier (phone number or email) is required" }]);
  const s = raw.trim();
  if (s.includes("@")) {
    const e = s.toLowerCase();
    if (!EMAIL_RE.test(e) || e.length > 254) throw Errors.validation([{ field: "identifier", message: "identifier must be a valid email address or Ghana phone number" }]);
    return { email: e };
  }
  const p = parseGhanaPhone(s);
  if (!p.ok) throw Errors.validation([{ field: "identifier", message: "identifier must be a valid Ghana phone number or email address" }]);
  return { phone: p.e164 };
}

export const AuthController = {
  async register(ctx: PublicContext) {
    ctx.limit(RateRules.REGISTER_IP, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const firstName = v.string("firstName", { required: true, max: 60, format: "personName" });
    const lastName = v.string("lastName", { required: true, max: 60, format: "personName" });
    const phone = v.phone("phone", { required: true });
    const email = v.email("email", { nullable: true });
    const password = v.string("password", { required: true, max: 200 });
    v.done();
    ctx.limit(RateRules.OTP_SEND_PHONE, phone);
    const res = await AuthService.register({ firstName, lastName, phone, email: email ?? null, password }, ctx.meta);
    return respond.created(res, "Account created. Enter the code we sent by SMS to confirm your phone number.");
  },

  async verifyPhone(ctx: PublicContext) {
    ctx.limit(RateRules.OTP_VERIFY, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    const code = v.string("code", { required: true, max: 6 });
    v.done();
    ctx.limit(RateRules.OTP_VERIFY, phone);
    return respond.ok(await AuthService.verifyPhone(phone, code, ctx.meta), "Phone number confirmed. Welcome to ChooLink!");
  },

  async resendCode(ctx: PublicContext) {
    ctx.limit(RateRules.OTP_SEND_IP, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    const purpose = v.enumValue("purpose", { PHONE_VERIFY: "PHONE_VERIFY", PASSWORD_RESET: "PASSWORD_RESET" }, { required: true });
    v.done();
    ctx.limit(RateRules.OTP_SEND_PHONE, phone);
    return respond.ok(await AuthService.resendCode(phone, purpose), "If this number can receive a code, it is on its way.");
  },

  async login(ctx: PublicContext) {
    ctx.limit(RateRules.LOGIN_IP, ctx.meta.ip);
    const body = await ctx.body();
    const id = parseIdentifier(body.identifier);
    const v = new Validator(body);
    const password = v.string("password", { required: true, max: 200 });
    v.done();
    ctx.limit(RateRules.LOGIN_ACCOUNT, id.phone ?? id.email);
    return respond.ok(await AuthService.login(id, password, ctx.meta), "Signed in");
  },

  async refresh(ctx: PublicContext) {
    ctx.limit(RateRules.REFRESH, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const refreshToken = v.string("refreshToken", { required: true, max: 200 });
    v.done();
    return respond.ok(await AuthService.refresh(refreshToken, ctx.meta), "Token refreshed");
  },

  async logout(ctx: AuthedContext) {
    await AuthService.logout(ctx.actor, ctx.meta);
    return respond.ok(undefined, "Signed out");
  },
  async logoutAll(ctx: AuthedContext) {
    await AuthService.logoutAll(ctx.actor, ctx.meta);
    return respond.ok(undefined, "Signed out on every device");
  },
  async me(ctx: AuthedContext) { return respond.ok(await AuthService.me(ctx.actor)); },
  async sessions(ctx: AuthedContext) { return respond.ok(await AuthService.listSessions(ctx.actor)); },
  async revokeSession(ctx: AuthedContext) {
    await AuthService.revokeSession(ctx.actor, ctx.id());
    return respond.ok(undefined, "Session revoked");
  },

  async changePassword(ctx: AuthedContext) {
    ctx.limit(RateRules.PASSWORD_CHANGE);
    const v = new Validator(await ctx.body());
    const currentPassword = v.string("currentPassword", { required: true, max: 200 });
    const newPassword = v.string("newPassword", { required: true, max: 200 });
    v.done();
    await AuthService.changePassword(ctx.actor, currentPassword, newPassword, ctx.meta);
    return respond.ok(undefined, "Password changed. Your other devices were signed out.");
  },

  async forgotPassword(ctx: PublicContext) {
    ctx.limit(RateRules.OTP_SEND_IP, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    v.done();
    ctx.limit(RateRules.OTP_SEND_PHONE, phone);
    return respond.ok(await AuthService.forgotPassword(phone), "If this number has an account, a reset code is on its way.");
  },

  async resetPassword(ctx: PublicContext) {
    ctx.limit(RateRules.OTP_VERIFY, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const phone = v.phone("phone", { required: true });
    const code = v.string("code", { required: true, max: 6 });
    const newPassword = v.string("newPassword", { required: true, max: 200 });
    v.done();
    await AuthService.resetPassword(phone, code, newPassword, ctx.meta);
    return respond.ok(undefined, "Password changed. You can sign in now.");
  },

  async verifyActivation(ctx: PublicContext) {
    ctx.limit(RateRules.TOKEN_REDEEM, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const token = v.string("token", { required: true, max: 200 });
    v.done();
    return respond.ok(await AuthService.verifyActivation(token));
  },

  /** The link from the "confirm your e-mail" message. */
  async verifyEmail(ctx: PublicContext) {
    ctx.limit(RateRules.TOKEN_REDEEM, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const token = v.string("token", { required: true, max: 200 });
    v.done();
    return respond.ok(await AuthService.verifyEmail(token!), "E-mail confirmed");
  },

  /** Signed-in: send the confirmation link again. */
  async resendEmailVerification(ctx: AuthedContext) {
    ctx.limit(RateRules.OTP_SEND_PHONE);
    const r = await AuthService.sendEmailVerification(ctx.actor.userId);
    return respond.ok(r, r.sent ? `We sent a link to ${r.email}.` : r.email ? "Your e-mail is already confirmed." : "Add an e-mail address first.");
  },

  async activate(ctx: PublicContext) {
    ctx.limit(RateRules.TOKEN_REDEEM, ctx.meta.ip);
    const v = new Validator(await ctx.body());
    const token = v.string("token", { required: true, max: 200 });
    const password = v.string("password", { required: true, max: 200 });
    v.done();
    return respond.ok(await AuthService.activate(token, password, ctx.meta), "Account activated");
  },
};
