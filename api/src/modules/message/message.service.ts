import { randomUUID } from "node:crypto";
import { getDataSource } from "@/database/data-source";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { getEmailProvider } from "@/lib/email/getEmailProvider";
import { classifyEmailError } from "@/lib/email/emailErrors";
import { announcementTemplate } from "@/lib/email/templates";
import { getSmsProvider } from "@/lib/sms/getSmsProvider";
import { SmsService } from "@/lib/sms/sms.service";
import { notify, dispatchAfterCommit } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { PushService } from "@/lib/push/push.service";
import { exclusively } from "@/lib/cron/exclusive";
import { runAfterResponse } from "@/lib/runAfterResponse";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { previewAudience, resolvedCte, selectedProblems } from "./message.audience";
import { processMessageCampaigns } from "./message.worker";
import {
  CAMPAIGN_LIFETIME_HOURS, RETRY_MAX_AGE_DAYS, SKIP_REASONS, contentHash, maskEmail, maskPhone, ownUrl, readUnsubscribeToken, unsubscribeUrl,
  type AudienceGroup, type Channel, type Kind, type MessageContent,
} from "./message.shared";

export interface MessageInput { kind: Kind; audience: AudienceGroup[]; channels: Channel[]; content: MessageContent }

const DUPLICATE_WINDOW_MINUTES = 10;
const PHONE_OK = /^\+233[235][0-9]{8}$/;
const CHANNEL_NAME: Record<Channel, string> = { EMAIL: "Email", SMS: "SMS", PUSH: "Push" };

function channelStatus(): Record<Channel, { available: boolean; problem?: string }> {
  const out: Record<Channel, { available: boolean; problem?: string }> = { EMAIL: { available: true }, SMS: { available: true }, PUSH: { available: true } };
  try { getEmailProvider(); } catch { out.EMAIL = { available: false, problem: "Email is not set up on the server (EMAIL_PROVIDER)." }; }
  try { getSmsProvider(); } catch { out.SMS = { available: false, problem: "SMS is not set up on the server (SMS_PROVIDER)." }; }
  // Push is always accepted: the in-app notice is written regardless, and device messages wait until push is configured.
  return out;
}

const labelled = (skipped: Record<string, number>) => Object.entries(skipped).map(([reason, count]) => ({ reason, label: SKIP_REASONS[reason] ?? reason, count }));

type PreviewResult = Awaited<ReturnType<typeof previewAudience>>;

async function rules(m: Pick<import("typeorm").EntityManager, "query">) {
  return {
    enabled: await PlatformSettingService.value("messages.enabled", m as never) as boolean,
    max: await PlatformSettingService.value("messages.max_recipients", m as never) as number,
    smsMax: await PlatformSettingService.value("messages.sms_max_recipients", m as never) as number,
    promoSms: await PlatformSettingService.value("messages.allow_promotional_sms", m as never) as boolean,
  };
}

/** Everything that stops a send, in words an administrator can act on. Used by preview (to show them) and create (to refuse). */
function blockers(input: MessageInput, p: PreviewResult, r: Awaited<ReturnType<typeof rules>>, status: ReturnType<typeof channelStatus>): { code: string; message: string }[] {
  const out: { code: string; message: string }[] = [];
  if (!r.enabled) out.push({ code: "MESSAGES_OFF", message: "Sending messages is switched off in Platform settings." });
  for (const c of input.channels) if (!status[c].available) out.push({ code: "CHANNEL_UNAVAILABLE", message: status[c].problem ?? `${CHANNEL_NAME[c]} is not available.` });
  const deliveries = input.channels.reduce((n, c) => n + p.channels[c].people, 0);
  if (p.people === 0) out.push({ code: "NO_ONE", message: "This audience has nobody active to send to." });
  else if (deliveries === 0) out.push({ code: "NO_ONE_REACHABLE", message: "Nobody in this audience can be reached on the chosen channels." });
  if (p.people > r.max) out.push({ code: "TOO_MANY", message: `This reaches ${p.people} people; one message may go to at most ${r.max}. Narrow the audience or raise the limit in Platform settings.` });
  if (input.channels.includes("SMS")) {
    if (input.kind === "PROMOTIONAL" && !r.promoSms) out.push({ code: "PROMO_SMS_OFF", message: "Promotional messages cannot go by SMS (people cannot opt out of an SMS). Send it as a service message, or use email and push." });
    if (p.channels.SMS.people > r.smsMax) out.push({ code: "TOO_MANY_SMS", message: `This would send ${p.channels.SMS.people} SMS messages; the limit is ${r.smsMax}. SMS costs money for every part.` });
  }
  return out;
}

const progressOf = async (ids: string[]) => {
  const db = await getDataSource();
  const rows = ids.length ? rowsOf<{ campaign_id: string; channel: Channel; status: string; n: number }>(await db.query(
    `SELECT campaign_id, channel, status, count(*)::int AS n FROM message_deliveries WHERE campaign_id = ANY($1::uuid[]) GROUP BY 1, 2, 3`, [ids])) : [];
  const map = new Map<string, Record<string, Record<string, number>>>();
  for (const r of rows) {
    const c = map.get(r.campaign_id) ?? {}; const ch = c[r.channel] ?? { total: 0, pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0, cancelled: 0 };
    ch[r.status.toLowerCase()] = r.n; ch.total += r.n; c[r.channel] = ch; map.set(r.campaign_id, c);
  }
  return (id: string, channels: Channel[]) => Object.fromEntries(channels.map((c) => [c, map.get(id)?.[c] ?? { total: 0, pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0, cancelled: 0 }]));
};

interface CampaignRow {
  id: string; created_by_user_id: string; kind: Kind; status: string; channels: Channel[]; audience: AudienceGroup[]; content: MessageContent;
  recipient_count: number; skipped: Record<string, Record<string, number>>; cancelled_at: Date | null; cancel_reason: string | null; finished_at: Date | null; created_at: Date;
  creator_name?: string | null; cancelled_by_name?: string | null;
}

const headline = (c: MessageContent) => c.email?.subject ?? c.push?.title ?? (c.sms ? c.sms.text.slice(0, 80) : "");

let kickTimer: ReturnType<typeof setTimeout> | null = null;

export const MessageService = {
  channelStatus,

  async preview(input: MessageInput) {
    const db = await getDataSource();
    const status = channelStatus();
    const [p, problems, r] = await Promise.all([previewAudience(db, input.audience, input.kind), selectedProblems(db, input.audience), rules(db)]);
    const blocks = blockers(input, p, r, status);
    const warnings: string[] = [];
    if (input.channels.includes("PUSH")) {
      if (!PushService.canDeliver()) warnings.push("Push delivery is not configured on the server yet. People still get the message in the app; phone notifications wait until it is.");
      else if (p.channels.PUSH.people > p.pushDevices) warnings.push(`${p.channels.PUSH.people - p.pushDevices} people have not turned on notifications on any device; they will see the message in the app only.`);
    }
    if (problems.length) warnings.push(`${problems.length} of the people or stores you picked cannot be reached (see the list).`);
    return {
      kind: input.kind, people: p.people, byGroup: p.byGroup, pushDevices: p.pushDevices,
      channels: Object.fromEntries(input.channels.map((c) => [c, { people: p.channels[c].people, skipped: labelled(p.channels[c].skipped), available: status[c].available }])),
      problems, warnings, blockers: blocks, canSend: blocks.length === 0,
      limits: { maxRecipients: r.max, smsMaxRecipients: r.smsMax, promotionalSms: r.promoSms },
    };
  },

  async create(actor: Actor, input: MessageInput & { idempotencyKey: string; expected: Partial<Record<Channel, number>> }, meta: RequestMeta) {
    const db = await getDataSource();
    const status = channelStatus();
    const hash = contentHash(input);
    const content: MessageContent = {};
    for (const c of input.channels) content[c.toLowerCase() as "email" | "sms" | "push"] = input.content[c.toLowerCase() as "email" | "sms" | "push"] as never;

    const out = await db.transaction(async (m) => {
      // One administrator's sends are handled one at a time, so a double click or a retry cannot create two campaigns.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`msg-create:${actor.userId}`]);
      const same = rowsOf<{ id: string }>(await m.query(`SELECT id FROM message_campaigns WHERE created_by_user_id = $1 AND idempotency_key = $2`, [actor.userId, input.idempotencyKey]))[0];
      if (same) return { id: same.id, replay: true };

      const dupe = rowsOf<{ id: string }>(await m.query(
        `SELECT id FROM message_campaigns WHERE created_by_user_id = $1 AND content_hash = $2 AND status <> 'CANCELLED' AND created_at > now() - ($3 || ' minutes')::interval LIMIT 1`,
        [actor.userId, hash, String(DUPLICATE_WINDOW_MINUTES)]))[0];
      if (dupe) throw appError(ErrorCodes.INVALID_STATE, `You sent this same message to this same audience in the last ${DUPLICATE_WINDOW_MINUTES} minutes. Check the message list, or change the message if you really mean to send another.`, 409, "duplicate_message");

      const r = await rules(m);
      const p = await previewAudience(m, input.audience, input.kind);
      const blocks = blockers(input, p, r, status);
      if (blocks.length) throw appError(ErrorCodes.INVALID_STATE, blocks[0].message, 422, "message_blocked", blocks.map((b) => ({ field: b.code, message: b.message })));

      // What the administrator confirmed must still be what is about to happen.
      const drift = input.channels.filter((c) => {
        const want = input.expected[c] ?? 0, got = p.channels[c].people;
        return Math.abs(got - want) > Math.max(5, Math.ceil(want * 0.05));
      });
      if (drift.length) {
        throw appError(ErrorCodes.INVALID_STATE, "The audience changed since you previewed it. Review the new numbers and confirm again.", 409, "audience_changed",
          drift.map((c) => ({ field: c, message: `${CHANNEL_NAME[c]}: you confirmed ${input.expected[c] ?? 0}, now ${p.channels[c].people}` })));
      }

      const skippedStore = Object.fromEntries(input.channels.map((c) => [c, p.channels[c].skipped]));
      const created = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO message_campaigns (created_by_user_id, idempotency_key, kind, status, channels, audience, content, content_hash, recipient_count, skipped)
         VALUES ($1, $2, $3, 'SENDING', $4::text[], $5::jsonb, $6::jsonb, $7, $8, $9::jsonb) RETURNING id`,
        [actor.userId, input.idempotencyKey, input.kind, input.channels, JSON.stringify(input.audience), JSON.stringify(content), hash, p.people, JSON.stringify(skippedStore)]))[0];

      const { sql, params } = resolvedCte(input.audience, input.kind);
      const idParam = `$${params.length + 1}`;
      const parts: string[] = [];
      if (input.channels.includes("EMAIL")) parts.push(`SELECT user_id, group_type, vendor_id, 'EMAIL'::text AS channel, lower(email) AS address FROM resolved WHERE email_skip IS NULL`);
      if (input.channels.includes("SMS")) parts.push(`SELECT user_id, group_type, vendor_id, 'SMS'::text AS channel, phone AS address FROM resolved WHERE sms_skip IS NULL`);
      if (input.channels.includes("PUSH")) parts.push(`SELECT user_id, group_type, vendor_id, 'PUSH'::text AS channel, NULL::text AS address FROM resolved WHERE push_skip IS NULL`);
      const inserted = rowsOf<{ channel: Channel }>(await m.query(
        `WITH ${sql}
         INSERT INTO message_deliveries (campaign_id, user_id, channel, address, group_type, vendor_id, expires_at)
         SELECT ${idParam}::uuid, t.user_id, t.channel, t.address, t.group_type, t.vendor_id, now() + ($${params.length + 2} || ' hours')::interval
           FROM (${parts.join(" UNION ALL ")}) t
         ON CONFLICT DO NOTHING RETURNING channel`, [...params, created.id, String(CAMPAIGN_LIFETIME_HOURS)]));
      if (!inserted.length) throw appError(ErrorCodes.INVALID_STATE, "Nobody in this audience can be reached on the chosen channels.", 422, "no_one_reachable");
      const counts = Object.fromEntries(input.channels.map((c) => [c, inserted.filter((i) => i.channel === c).length]));

      await writeAuditLog({
        actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.MESSAGE_SENT, entityType: "message_campaigns", entityId: created.id,
        summary: `Sent a ${input.kind.toLowerCase()} message to ${p.people} people by ${input.channels.map((c) => CHANNEL_NAME[c]).join(", ")}`,
        newValues: { kind: input.kind, channels: input.channels, people: p.people, deliveries: counts, headline: headline(content).slice(0, 120), audience: input.audience.map((g) => ({ type: g.type, mode: g.mode, count: g.ids?.length })) }, meta,
      }, m);
      return { id: created.id, replay: false };
    });

    if (!out.replay) MessageService.kick();
    return { ...(await MessageService.get(out.id)), replay: out.replay };
  },

  /** Starts the worker right after the response, and again until nothing is due. The cron job is the safety net if this process dies. */
  kick(): void {
    if (process.env.MESSAGES_AUTOSTART === "0") return;
    runAfterResponse("admin-messages", async () => {
      const r = await exclusively("admin-messages", () => processMessageCampaigns({ budgetMs: 8 * 60_000 }));
      if ("more" in r && r.more && !kickTimer) {
        kickTimer = setTimeout(() => { kickTimer = null; MessageService.kick(); }, Math.max(1000, r.nextInMs ?? 5000));
        kickTimer.unref?.();
      }
    });
  },

  /** Sends the message to the administrator's own contacts only, immediately, so they can see exactly how it arrives. Nothing is recorded as a campaign. */
  async test(actor: Actor, input: MessageInput, meta: RequestMeta) {
    const db = await getDataSource();
    const me = rowsOf<{ email: string | null; email_ok: boolean; phone: string | null }>(await db.query(
      `SELECT email, (email_verified_at IS NOT NULL) AS email_ok, phone FROM users WHERE id = $1`, [actor.userId]))[0];
    const result: Record<string, { ok: boolean; to?: string | null; error?: string; devices?: number }> = {};
    const promotional = input.kind === "PROMOTIONAL";
    for (const c of input.channels) {
      try {
        if (c === "EMAIL") {
          const e = input.content.email!;
          if (!me?.email || !me.email_ok) throw new Error("Your own account has no confirmed email address.");
          const t = announcementTemplate({ subject: `[Test] ${e.subject}`, body: e.body, actionLabel: e.actionLabel, actionUrl: e.actionUrl ? ownUrl(e.actionUrl) : undefined, promotional, unsubscribeUrl: promotional ? unsubscribeUrl(actor.userId) : undefined });
          await getEmailProvider().send({ to: me.email, subject: t.subject, html: t.html, text: t.text });
          result.EMAIL = { ok: true, to: maskEmail(me.email) };
        } else if (c === "SMS") {
          if (!me?.phone || !PHONE_OK.test(me.phone)) throw new Error("Your own account has no valid Ghana phone number.");
          await SmsService.sendOnce({ to: me.phone, body: `[Test] ${input.content.sms!.text}`, type: "notification" });
          result.SMS = { ok: true, to: maskPhone(me.phone) };
        } else {
          const p = input.content.push!;
          const n = await db.transaction((m) => notify(m, {
            type: NotificationType.TEST, userIds: [actor.userId], title: `[Test] ${p.title}`, body: p.body, url: p.url || "/", data: { test: true },
            dedupeKey: `admin-message-test:${randomUUID()}`, push: { urgency: "normal", ttlSeconds: 3600 } }));
          dispatchAfterCommit();
          result.PUSH = { ok: true, devices: n.push };
        }
      } catch (err) {
        const message = c === "EMAIL" && !(err instanceof Error && /^Your own/.test(err.message)) ? classifyEmailError(err).message : err instanceof Error ? err.message : "Could not send";
        result[c] = { ok: false, error: message.slice(0, 300) };
      }
    }
    await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.MESSAGE_TEST, summary: `Sent a test message to themselves by ${input.channels.join(", ")}`, meta });
    return result;
  },

  async list(q: { page: number; limit: number; skip: number; status?: string; kind?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { args.push(q.status.toUpperCase()); where.push(`c.status = $${args.length}`); }
    if (q.kind) { args.push(q.kind.toUpperCase()); where.push(`c.kind = $${args.length}`); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM message_campaigns c ${w}`, args))[0].n;
    const rows = rowsOf<CampaignRow>(await db.query(
      `SELECT c.*, u.first_name || ' ' || u.last_name AS creator_name FROM message_campaigns c LEFT JOIN users u ON u.id = c.created_by_user_id ${w}
        ORDER BY c.created_at DESC, c.id LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    const progress = await progressOf(rows.map((r) => r.id));
    return {
      items: rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, channels: r.channels, headline: headline(r.content), recipientCount: r.recipient_count,
        createdAt: r.created_at, finishedAt: r.finished_at, createdBy: { id: r.created_by_user_id, name: r.creator_name ?? null }, progress: progress(r.id, r.channels) })),
      meta: buildPaginationMeta(total, q.page, q.limit),
    };
  },

  async get(id: string) {
    const db = await getDataSource();
    const c = rowsOf<CampaignRow>(await db.query(
      `SELECT c.*, u.first_name || ' ' || u.last_name AS creator_name, x.first_name || ' ' || x.last_name AS cancelled_by_name
         FROM message_campaigns c LEFT JOIN users u ON u.id = c.created_by_user_id LEFT JOIN users x ON x.id = c.cancelled_by_user_id WHERE c.id = $1`, [id]))[0];
    if (!c) throw Errors.notFound("Message");
    const progress = (await progressOf([id]))(id, c.channels);

    const failures = rowsOf<{ channel: Channel; error_kind: string; last_error: string | null; n: number }>(await db.query(
      `SELECT channel, error_kind, last_error, count(*)::int AS n FROM message_deliveries WHERE campaign_id = $1 AND status = 'FAILED'
        GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 10`, [id]));
    const waiting = rowsOf<{ channel: Channel; last_error: string; n: number }>(await db.query(
      `SELECT channel, last_error, count(*)::int AS n FROM message_deliveries WHERE campaign_id = $1 AND status = 'PENDING' AND last_error IS NOT NULL
        GROUP BY 1, 2 ORDER BY n DESC LIMIT 3`, [id]));
    const kinds = rowsOf<{ error_kind: string; n: number }>(await db.query(
      `SELECT error_kind, count(*)::int AS n FROM message_deliveries WHERE campaign_id = $1 AND status = 'FAILED' GROUP BY 1`, [id]));
    const k = Object.fromEntries(kinds.map((x) => [x.error_kind, x.n])) as Record<string, number>;
    const devices = c.channels.includes("PUSH") ? rowsOf<{ status: string; n: number }>(await db.query(
      `SELECT pn.status, count(*)::int AS n FROM notifications n JOIN push_notifications pn ON pn.notification_id = n.id
        WHERE n.type = 'ADMIN_MESSAGE' AND n.data->>'campaignId' = $1 GROUP BY 1`, [id])) : [];
    const ageOk = Date.now() - new Date(c.created_at).getTime() < RETRY_MAX_AGE_DAYS * 86_400_000;
    const retryable = (k.TRANSIENT ?? 0) + (k.UNKNOWN ?? 0);

    // Names of the people or stores picked by hand (first few), so the page can say who it was for.
    const picked: Record<string, { id: string; name: string }[]> = {};
    for (const g of c.audience) {
      if (g.mode !== "SELECTED" || !g.ids?.length) continue;
      const ids = g.ids.slice(0, 20);
      picked[g.type] = g.type === "VENDOR"
        ? rowsOf<{ id: string; name: string }>(await db.query(`SELECT id, name FROM vendors WHERE id = ANY($1::uuid[]) ORDER BY name`, [ids]))
        : rowsOf<{ id: string; name: string }>(await db.query(`SELECT id, first_name || ' ' || last_name AS name FROM users WHERE id = ANY($1::uuid[]) ORDER BY first_name, last_name`, [ids]));
    }
    return {
      id: c.id, kind: c.kind, status: c.status, channels: c.channels, audience: c.audience, pickedNames: picked, content: c.content,
      recipientCount: c.recipient_count, skipped: Object.fromEntries(Object.entries(c.skipped).map(([ch, s]) => [ch, labelled(s)])),
      createdAt: c.created_at, finishedAt: c.finished_at, createdBy: { id: c.created_by_user_id, name: c.creator_name ?? null },
      cancelledAt: c.cancelled_at, cancelledBy: c.cancelled_by_name ?? null, cancelReason: c.cancel_reason,
      progress,
      failures: failures.map((f) => ({ channel: f.channel, kind: f.error_kind, reason: f.last_error, count: f.n })),
      waiting: waiting.map((w) => ({ channel: w.channel, reason: w.last_error, count: w.n })),
      devices: Object.fromEntries(devices.map((d) => [d.status.toLowerCase(), d.n])),
      retry: { transient: k.TRANSIENT ?? 0, unknown: k.UNKNOWN ?? 0, permanent: k.PERMANENT ?? 0 },
      canCancel: c.status === "SENDING",
      canRetry: c.status !== "CANCELLED" && ageOk && retryable > 0,
    };
  },

  async deliveries(id: string, q: { page: number; limit: number; skip: number; channel?: string; status?: string }) {
    const db = await getDataSource();
    if (!rowsOf(await db.query(`SELECT 1 FROM message_campaigns WHERE id = $1`, [id])).length) throw Errors.notFound("Message");
    const args: unknown[] = [id]; const where = ["d.campaign_id = $1"];
    if (q.channel) { args.push(q.channel.toUpperCase()); where.push(`d.channel = $${args.length}`); }
    if (q.status) { args.push(q.status.toUpperCase()); where.push(`d.status = $${args.length}`); }
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM message_deliveries d WHERE ${w}`, args))[0].n;
    const rows = rowsOf<Record<string, unknown>>(await db.query(
      `SELECT d.id, d.user_id, d.channel, d.address, d.group_type, d.status, d.error_kind, d.last_error, d.attempt_count, d.sent_at, d.units, d.created_at,
              u.first_name || ' ' || u.last_name AS name, v.name AS vendor_name
         FROM message_deliveries d JOIN users u ON u.id = d.user_id LEFT JOIN vendors v ON v.id = d.vendor_id
        WHERE ${w} ORDER BY d.status = 'FAILED' DESC, d.created_at, d.id LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    return {
      items: rows.map((r) => ({
        id: r.id, userId: r.user_id, name: r.name, groupType: r.group_type, vendorName: r.vendor_name ?? null, channel: r.channel,
        to: r.channel === "EMAIL" ? maskEmail(r.address as string) : r.channel === "SMS" ? maskPhone(r.address as string) : null,
        status: r.status, errorKind: r.error_kind ?? null, reason: r.last_error ?? null, attempts: r.attempt_count, sentAt: r.sent_at, smsParts: r.units ?? null,
      })),
      meta: buildPaginationMeta(total, q.page, q.limit),
    };
  },

  async cancel(actor: Actor, id: string, reason: string | undefined, meta: RequestMeta) {
    const db = await getDataSource();
    const stopped = await db.transaction(async (m) => {
      const c = rowsOf<{ status: string }>(await m.query(`SELECT status FROM message_campaigns WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!c) throw Errors.notFound("Message");
      if (c.status === "CANCELLED") throw Errors.invalidState("This message was already cancelled.");
      if (c.status === "COMPLETED") throw Errors.invalidState("This message has already been sent to everyone, so there is nothing left to cancel.");
      await m.query(`UPDATE message_campaigns SET status = 'CANCELLED', cancelled_at = now(), cancelled_by_user_id = $2, cancel_reason = $3, finished_at = now(), updated_at = now() WHERE id = $1`, [id, actor.userId, reason ?? null]);
      const rows = rowsOf<{ id: string }>(await m.query(
        `UPDATE message_deliveries SET status = 'CANCELLED', last_error = 'Cancelled before it was sent', updated_at = now() WHERE campaign_id = $1 AND status = 'PENDING' RETURNING id`, [id]));
      // Phone notifications already queued but not yet handed to the browser's push service are withdrawn too.
      const devices = rowsOf<{ id: string }>(await m.query(
        `UPDATE push_notifications pn SET status = 'SKIPPED', last_error_message = 'Message cancelled', updated_at = now()
           FROM notifications n WHERE n.id = pn.notification_id AND n.type = 'ADMIN_MESSAGE' AND n.data->>'campaignId' = $1 AND pn.status = 'QUEUED' RETURNING pn.id`, [id]));
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.MESSAGE_CANCELLED, entityType: "message_campaigns", entityId: id,
        summary: `Cancelled a message: ${rows.length} not yet sent, ${devices.length} phone notifications withdrawn`, newValues: { reason: reason ?? null, notSent: rows.length, withdrawn: devices.length }, meta }, m);
      return { notSent: rows.length, withdrawn: devices.length };
    });
    return { ...(await MessageService.get(id)), stopped };
  },

  async retryFailed(actor: Actor, id: string, includeUnknown: boolean, meta: RequestMeta) {
    const db = await getDataSource();
    const requeued = await db.transaction(async (m) => {
      const c = rowsOf<{ status: string; age_ok: boolean }>(await m.query(
        `SELECT status, created_at > now() - ($2 || ' days')::interval AS age_ok FROM message_campaigns WHERE id = $1 FOR UPDATE`, [id, String(RETRY_MAX_AGE_DAYS)]))[0];
      if (!c) throw Errors.notFound("Message");
      if (c.status === "CANCELLED") throw Errors.invalidState("This message was cancelled, so it cannot be retried.");
      if (!c.age_ok) throw Errors.invalidState(`Failed messages can only be retried within ${RETRY_MAX_AGE_DAYS} days; this one is older, so a late message is not sent.`);
      const kinds = includeUnknown ? ["TRANSIENT", "UNKNOWN"] : ["TRANSIENT"];
      const rows = rowsOf<{ id: string }>(await m.query(
        `UPDATE message_deliveries SET status = 'PENDING', attempt_count = 0, next_attempt_at = now(), expires_at = now() + ($3 || ' hours')::interval,
                error_kind = NULL, last_error = NULL, processing_started_at = NULL, updated_at = now()
          WHERE campaign_id = $1 AND status = 'FAILED' AND error_kind = ANY($2::text[]) RETURNING id`, [id, kinds, String(CAMPAIGN_LIFETIME_HOURS)]));
      if (!rows.length) throw Errors.invalidState(includeUnknown ? "Nothing failed in a way that can be retried." : "No failed messages can be retried safely. Some may have been delivered anyway (their outcome is unknown): you can retry those on purpose.");
      await m.query(`UPDATE message_campaigns SET status = 'SENDING', finished_at = NULL, updated_at = now() WHERE id = $1`, [id]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.MESSAGE_RETRIED, entityType: "message_campaigns", entityId: id,
        summary: `Retried ${rows.length} failed deliveries${includeUnknown ? " (including ones that may already have been delivered)" : ""}`, newValues: { retried: rows.length, includeUnknown }, meta }, m);
      return rows.length;
    });
    MessageService.kick();
    return { ...(await MessageService.get(id)), requeued };
  },

  // ── people's own choice about offers and news ──
  async preferences(userId: string) {
    const db = await getDataSource();
    const r = rowsOf<{ opted_out: boolean }>(await db.query(`SELECT marketing_opt_out_at IS NOT NULL AS opted_out FROM users WHERE id = $1`, [userId]))[0];
    if (!r) throw Errors.notFound("Account");
    return { promotionalMessages: !r.opted_out };
  },

  async setPreferences(userId: string, promotionalMessages: boolean, meta: RequestMeta) {
    const changed = await MessageService.applyOptOut(userId, !promotionalMessages, meta);
    return { promotionalMessages, changed };
  },

  /** From the link at the bottom of a promotional email: no sign-in, so the link is signed. Repeating it is harmless. */
  async unsubscribe(token: string, meta: RequestMeta) {
    const userId = readUnsubscribeToken(token.trim());
    if (!userId) throw Errors.invalidInput("This unsubscribe link is not valid. Sign in and turn off offers and news in your account settings instead.");
    await MessageService.applyOptOut(userId, true, meta);
    return { unsubscribed: true };
  },

  async applyOptOut(userId: string, optOut: boolean, meta: RequestMeta): Promise<boolean> {
    const db = await getDataSource();
    return db.transaction(async (m) => {
      const rows = rowsOf<{ id: string }>(await m.query(
        optOut
          ? `UPDATE users SET marketing_opt_out_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL AND marketing_opt_out_at IS NULL RETURNING id`
          : `UPDATE users SET marketing_opt_out_at = NULL, updated_at = now() WHERE id = $1 AND deleted_at IS NULL AND marketing_opt_out_at IS NOT NULL RETURNING id`, [userId]));
      if (!rows.length) {
        if (!rowsOf(await m.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL`, [userId])).length) throw Errors.notFound("Account");
        return false;
      }
      await writeAuditLog({ actorUserId: userId, category: AuditCategory.ACCOUNT, action: optOut ? AuditAction.MARKETING_OPT_OUT : AuditAction.MARKETING_OPT_IN,
        entityType: "users", entityId: userId, summary: optOut ? "Stopped offers and news messages" : "Turned offers and news messages back on", meta }, m);
      return true;
    });
  },
};
