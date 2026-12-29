import { respond } from "@/lib/http/response";
import { paginationFrom } from "@/lib/http/pagination";
import { CustomAppError } from "@/lib/errors/customAppError";
import { Errors } from "@/lib/errors/errors";
import { RateRules } from "@/lib/rateLimit/rules";
import { neutralizeForeignLinks } from "@/lib/notifications/smsOutbox";
import { SMS_MAX_SEGMENTS, smsInfo } from "@/lib/sms/segments";
import { Validator, qs } from "@/lib/validation/validator";
import type { AuthedContext, PublicContext } from "@/middleware/routes";
import { searchAudience } from "./message.audience";
import { MessageService, type MessageInput } from "./message.service";
import {
  CHANNELS, GROUP_TYPES, KINDS, MAX_SELECTED_IDS, VENDOR_STATUSES, ownPath,
  type AudienceGroup, type Channel, type GroupType, type MessageContent,
} from "./message.shared";

const enumOf = <T extends readonly string[]>(list: T) => Object.fromEntries(list.map((x) => [x, x])) as { [K in T[number]]: K };
const groupTypes = enumOf(GROUP_TYPES);
const kinds = enumOf(KINDS);
const modes = { ALL: "ALL", SELECTED: "SELECTED" } as const;
const vendorStatuses = new Set<string>(VENDOR_STATUSES);

/** Moves a sub-validator's problems into the main one, so the caller sees every mistake in one answer. */
function merge(into: Validator, sub: Validator): void {
  try { sub.done(); } catch (e) {
    if (e instanceof CustomAppError && e.details) for (const d of e.details) into.fail(d.field ?? "", d.message);
    else throw e;
  }
}

function readAudience(v: Validator): AudienceGroup[] {
  const raw = v.raw("audience");
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > GROUP_TYPES.length) { v.fail("audience", "audience must list who the message is for (administrators, vendors, customers)"); return []; }
  const out: AudienceGroup[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) { v.fail(`audience.${i}`, "must be an object"); return; }
    const sv = new Validator(item as Record<string, unknown>, `audience.${i}.`);
    const type = sv.enumValue("type", groupTypes, { required: true }) as GroupType | undefined;
    const mode = sv.enumValue("mode", modes, { required: true });
    if (!type || !mode) { merge(v, sv); return; }
    const g: AudienceGroup = { type, mode };
    if (mode === "SELECTED") {
      g.ids = sv.uuidArray("ids", { required: true, min: 1, max: MAX_SELECTED_IDS });
      if (type === "VENDOR") g.includeStaff = sv.boolean("includeStaff") ?? false;
    } else if (type === "VENDOR") {
      g.includeStaff = sv.boolean("includeStaff") ?? false;
      const statuses = sv.stringArray("statuses", { max: VENDOR_STATUSES.length, pattern: /^[A-Z_]+$/ }) ?? ["VERIFIED"];
      if (!statuses.length || statuses.some((s) => !vendorStatuses.has(s))) sv.fail("statuses", `statuses must be some of ${VENDOR_STATUSES.join(", ")}`);
      g.statuses = statuses;
    }
    merge(v, sv);
    out.push(g);
  });
  if (new Set(out.map((g) => g.type)).size !== out.length) v.fail("audience", "each group (administrators, vendors, customers) can be listed once");
  return out;
}

function readContent(v: Validator, channels: Channel[]): MessageContent {
  const content: MessageContent = {};
  if (channels.includes("EMAIL")) {
    const e = v.nested("email");
    const subject = e.string("subject", { required: true, min: 3, max: 150, collapse: true });
    const body = e.string("body", { required: true, min: 5, max: 5000, format: "sentence" });
    const actionLabel = e.string("actionLabel", { max: 40, collapse: true });
    const rawUrl = e.string("actionUrl", { max: 300 });
    let actionUrl: string | undefined;
    if (rawUrl) {
      actionUrl = ownPath(rawUrl) ?? undefined;
      if (!actionUrl) e.fail("actionUrl", "The button can only link to a page on ChooLink (for example /orders)");
    }
    if (!!actionLabel !== !!rawUrl) e.fail(actionLabel ? "actionUrl" : "actionLabel", "A button needs both a label and a link");
    if (subject && body) content.email = { subject, body, ...(actionLabel && actionUrl ? { actionLabel, actionUrl } : {}) };
  }
  if (channels.includes("SMS")) {
    const s = v.nested("sms");
    const text = s.string("text", { required: true, min: 2, max: 1000, format: "sentence" });
    if (text) {
      const info = smsInfo(text);
      if (info.segments > SMS_MAX_SEGMENTS) s.fail("text", `This SMS would take ${info.segments} parts; the most is ${SMS_MAX_SEGMENTS}. Shorten it${info.encoding === "UNICODE" ? " (emoji and curly quotes make each part shorter)" : ""}.`);
      if (neutralizeForeignLinks(text) !== text) s.fail("text", "An SMS can only link to ChooLink's own site. Remove the other web address.");
      content.sms = { text };
    }
  }
  if (channels.includes("PUSH")) {
    const p = v.nested("push");
    const title = p.string("title", { required: true, min: 2, max: 65, collapse: true });
    const body = p.string("body", { required: true, min: 2, max: 240, format: "sentence" });
    const rawUrl = p.string("url", { max: 300 });
    let url = "/";
    if (rawUrl) { const own = ownPath(rawUrl); if (own) url = own; else p.fail("url", "The link can only go to a page on ChooLink (for example /orders)"); }
    if (title && body) content.push = { title, body, url };
  }
  return content;
}

function readMessage(v: Validator): MessageInput {
  const kind = v.enumValue("kind", kinds, { required: true });
  const channels = (v.stringArray("channels", { required: true, max: 3, pattern: /^(EMAIL|SMS|PUSH)$/ }) ?? []) as Channel[];
  if (v.has("channels") && !channels.length) v.fail("channels", "Choose at least one way to send: email, SMS or push");
  const audience = readAudience(v);
  const content = readContent(v, channels);
  return { kind: kind ?? "SERVICE", audience, channels: CHANNELS.filter((c) => channels.includes(c)), content };
}

export const MessageController = {
  async audience(ctx: AuthedContext) {
    ctx.limit(RateRules.MESSAGE_PREVIEW, ctx.actor.userId);
    const type = qs(ctx.query, "type", 10)?.toUpperCase();
    if (!type || !(GROUP_TYPES as readonly string[]).includes(type)) throw Errors.invalidInput("type must be ADMIN, VENDOR or CUSTOMER");
    const r = await searchAudience(type as GroupType, qs(ctx.query, "q", 60), paginationFrom(ctx.query));
    return respond.ok(r.items, "People", r.meta);
  },

  async preview(ctx: AuthedContext) {
    ctx.limit(RateRules.MESSAGE_PREVIEW, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const kind = v.enumValue("kind", kinds, { required: true });
    const channels = (v.stringArray("channels", { required: true, max: 3, pattern: /^(EMAIL|SMS|PUSH)$/ }) ?? []) as Channel[];
    if (v.has("channels") && !channels.length) v.fail("channels", "Choose at least one way to send: email, SMS or push");
    const audience = readAudience(v);
    v.done();
    return respond.ok(await MessageService.preview({ kind: kind!, audience, channels: CHANNELS.filter((c) => channels.includes(c)), content: {} }), "Preview");
  },

  async create(ctx: AuthedContext) {
    ctx.limit(RateRules.MESSAGE_SEND, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const input = readMessage(v);
    const idempotencyKey = v.string("idempotencyKey", { required: true, min: 8, max: 80, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: "idempotencyKey may only contain letters, digits, - and _" });
    const exp = v.nested("expectedRecipients");
    const expected: Partial<Record<Channel, number>> = {};
    for (const c of input.channels) expected[c] = exp.int(c, { required: true, min: 0, max: 1_000_000 });
    v.done();
    const r = await MessageService.create(ctx.actor, { ...input, idempotencyKey: idempotencyKey!, expected }, ctx.meta);
    return respond.created(r, r.replay ? "This message was already sent" : "Sending started");
  },

  async test(ctx: AuthedContext) {
    ctx.limit(RateRules.MESSAGE_TEST, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const kind = v.enumValue("kind", kinds, { required: true });
    const channels = (v.stringArray("channels", { required: true, max: 3, pattern: /^(EMAIL|SMS|PUSH)$/ }) ?? []) as Channel[];
    if (v.has("channels") && !channels.length) v.fail("channels", "Choose at least one way to send: email, SMS or push");
    const content = readContent(v, channels);
    v.done();
    return respond.ok(await MessageService.test(ctx.actor, { kind: kind!, audience: [], channels: CHANNELS.filter((c) => channels.includes(c)), content }, ctx.meta), "Test sent to you");
  },

  async list(ctx: AuthedContext) {
    const r = await MessageService.list({ ...paginationFrom(ctx.query), status: qs(ctx.query, "status", 12), kind: qs(ctx.query, "kind", 12) });
    return respond.ok(r.items, "Messages", r.meta);
  },
  async get(ctx: AuthedContext) { return respond.ok(await MessageService.get(ctx.id())); },
  async deliveries(ctx: AuthedContext) {
    const r = await MessageService.deliveries(ctx.id(), { ...paginationFrom(ctx.query), channel: qs(ctx.query, "channel", 5), status: qs(ctx.query, "status", 10) });
    return respond.ok(r.items, "Deliveries", r.meta);
  },
  async cancel(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.optionalBody());
    const reason = v.string("reason", { max: 300, collapse: true });
    v.done();
    return respond.updated(await MessageService.cancel(ctx.actor, ctx.id(), reason, ctx.meta), "Message cancelled");
  },
  async retryFailed(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.optionalBody());
    const includeUnknown = v.boolean("includeUnknown") ?? false;
    v.done();
    return respond.updated(await MessageService.retryFailed(ctx.actor, ctx.id(), includeUnknown, ctx.meta), "Retrying failed messages");
  },

  // ── the person's own choice ──
  async myPreferences(ctx: AuthedContext) { return respond.ok(await MessageService.preferences(ctx.actor.userId)); },
  async setMyPreferences(ctx: AuthedContext) {
    ctx.limit(RateRules.AUTHED_WRITE, ctx.actor.userId);
    const v = new Validator(await ctx.body());
    const promotionalMessages = v.boolean("promotionalMessages", { required: true })!;
    v.done();
    return respond.updated(await MessageService.setPreferences(ctx.actor.userId, promotionalMessages, ctx.meta), "Preferences saved");
  },
  async unsubscribe(ctx: PublicContext) {
    ctx.limit(RateRules.UNSUBSCRIBE);
    const v = new Validator(await ctx.body());
    const token = v.string("token", { required: true, max: 300 })!;
    v.done();
    return respond.ok(await MessageService.unsubscribe(token, ctx.meta), "You will no longer get offers and news");
  },
};
