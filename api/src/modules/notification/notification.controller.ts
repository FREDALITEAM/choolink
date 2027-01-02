import { Errors } from "@/lib/errors/errors";
import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { RateRules } from "@/lib/rateLimit/rules";
import { Validator, qsBool, qsUuid } from "@/lib/validation/validator";
import type { AuthedContext, VendorContext } from "@/middleware/routes";
import { NotificationService } from "./notification.service";

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export const NotificationController = {
  async list(ctx: AuthedContext) {
    const { items, meta } = await NotificationService.list(ctx.actor, { ...paginationFrom(ctx.query), unreadOnly: qsBool(ctx.query, "unreadOnly"), vendorId: qsUuid(ctx.query, "vendorId") });
    return respond.list(items, meta);
  },
  async unreadCount(ctx: AuthedContext) { return respond.ok(await NotificationService.unreadCount(ctx.actor)); },
  async markRead(ctx: AuthedContext) { await NotificationService.markRead(ctx.actor, ctx.id()); return respond.ok(undefined, "Marked as read"); },
  async markOrderRead(ctx: VendorContext) {
    const body = (await ctx.optionalBody()) ?? {};
    const v = new Validator(body);
    const raw = v.string("snapshotAt", { max: 40, nullable: true });
    v.done();
    const at = raw ? new Date(raw) : undefined;
    if (at && Number.isNaN(at.getTime())) throw Errors.validation([{ field: "snapshotAt", message: "snapshotAt must be a valid ISO-8601 date-time" }]);
    return respond.ok(await NotificationService.markOrderRead(ctx.actor, ctx.id(), at), "Notifications for this order marked as read");
  },
  async markAllRead(ctx: AuthedContext) { return respond.ok(await NotificationService.markAllRead(ctx.actor), "All marked as read"); },

  async pushConfig(ctx: AuthedContext) { void ctx; return respond.ok(NotificationService.pushConfig()); },
  async subscribe(ctx: AuthedContext) {
    ctx.limit(RateRules.PUSH_SUBSCRIBE);
    const body = await ctx.body();
    const v = new Validator(body);
    const endpoint = v.string("endpoint", { required: true, max: 2048 });
    const keys = v.nested("keys");
    const p256dh = keys.string("p256dh", { required: true, max: 255, pattern: BASE64URL, patternMessage: "must be base64url" });
    const auth = keys.string("auth", { required: true, max: 255, pattern: BASE64URL, patternMessage: "must be base64url" });
    const deviceLabel = v.string("deviceLabel", { max: 100, nullable: true }) ?? null;
    v.done();
    const expiresAt = typeof body.expirationTime === "number" && body.expirationTime > Date.now() ? new Date(body.expirationTime) : null;
    return respond.created(await NotificationService.subscribe(ctx.actor, { endpoint, p256dh, auth, expiresAt, userAgent: ctx.meta.userAgent, deviceLabel }), "This device will now receive notifications");
  },
  async devices(ctx: AuthedContext) { return respond.ok(await NotificationService.devices(ctx.actor)); },
  async removeDevice(ctx: AuthedContext) { await NotificationService.removeDevice(ctx.actor, ctx.id()); return respond.ok(undefined, "Device removed"); },
  async unsubscribe(ctx: AuthedContext) {
    const v = new Validator(await ctx.body());
    const endpoint = v.string("endpoint", { required: true, max: 2048 });
    v.done();
    await NotificationService.unsubscribe(ctx.actor, endpoint);
    return respond.ok(undefined, "Device removed");
  },
  async test(ctx: AuthedContext) { ctx.limit(RateRules.PUSH_TEST); return respond.ok(await NotificationService.sendTest(ctx.actor), "Test notification sent"); },
  async health(ctx: AuthedContext) { void ctx; return respond.ok(await NotificationService.health()); },
};
