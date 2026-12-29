import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { getEmailProvider } from "@/lib/email/getEmailProvider";
import { classifyEmailError } from "@/lib/email/emailErrors";
import { announcementTemplate } from "@/lib/email/templates";
import { getSmsProvider } from "@/lib/sms/getSmsProvider";
import { SmsService } from "@/lib/sms/sms.service";
import { SmsSendError } from "@/lib/sms/smsProvider";
import { notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { dispatchQueuedPush } from "@/lib/push/pushDispatcher";
import { PushService } from "@/lib/push/push.service";
import { IS_ADMIN } from "./message.audience";
import { SKIP_REASONS, ownUrl, unsubscribeUrl, type Channel, type EmailContent, type Kind, type MessageContent, type PushContent, type SmsContent } from "./message.shared";

/**
 * The delivery worker for administrator messages. message_deliveries IS the queue: one row per person per channel.
 *
 * Guarantees:
 *  - A row is claimed with FOR UPDATE SKIP LOCKED in a single statement, so two workers (the request that created the campaign, the cron
 *    job, a second server) never hold the same row.
 *  - Nothing is sent from inside a transaction; the outcome is written right after each send.
 *  - A person is never messaged twice by accident. A failure whose outcome is unknown (timeout, dropped connection) is recorded as
 *    FAILED/UNKNOWN and is NOT retried automatically: the provider may have accepted it. An administrator can retry those on purpose.
 *    A row left SENDING by a crashed worker is treated the same way (push excepted: its in-app notice is deduplicated, so it is re-queued).
 *  - Right before sending, the campaign, the account and the contact are checked again: cancelled, deactivated, opted-out or changed
 *    contacts are skipped, not messaged.
 *  - A failing provider is protected from our own retries: after repeated failed chunks the channel pauses (growing pauses) instead of
 *    burning every recipient's attempts.
 */

const STUCK_AFTER_SECONDS = 300;
const BACKOFF_SECONDS = [30, 120, 300, 600, 1200];
const CHUNK: Record<"EMAIL" | "SMS", number> = { EMAIL: 5, SMS: 5 };
const PUSH_CLAIM = 200;
const PUSH_BACKLOG_LIMIT = 1000;
const MAX_SLEEP_MS = 30_000;

export type MessageWorkerResult = {
  sent: Record<Channel, number>;
  failed: Record<Channel, number>;
  skipped: number;
  requeued: number;
  reaped: number;
  expired: number;
  completed: number;
  /** Work remains that is not due yet (or a channel is paused): call again in `nextInMs`. */
  more: boolean;
  nextInMs: number | null;
};

const blank = (): MessageWorkerResult => ({ sent: { EMAIL: 0, SMS: 0, PUSH: 0 }, failed: { EMAIL: 0, SMS: 0, PUSH: 0 }, skipped: 0, requeued: 0, reaped: 0, expired: 0, completed: 0, more: false, nextInMs: null });

// ── per-channel circuit breaker (memory of this process only; the database backoff covers other processes) ──
interface Breaker { bad: number; pausedUntil: number }
const breakers: Record<Channel, Breaker> = { EMAIL: { bad: 0, pausedUntil: 0 }, SMS: { bad: 0, pausedUntil: 0 }, PUSH: { bad: 0, pausedUntil: 0 } };
const paused = (c: Channel) => Math.max(0, breakers[c].pausedUntil - Date.now());
export function resetBreakers(): void { for (const c of Object.keys(breakers) as Channel[]) breakers[c] = { bad: 0, pausedUntil: 0 }; }
function chunkResult(c: Channel, anyGood: boolean, allBad: boolean): void {
  const b = breakers[c];
  if (anyGood) { b.bad = 0; b.pausedUntil = 0; return; }
  if (!allBad) return;
  b.bad += 1;
  if (b.bad >= 2) b.pausedUntil = Date.now() + Math.min(30_000 * 2 ** (b.bad - 2), 10 * 60_000);
}
function pauseFor(c: Channel, ms: number): void { breakers[c].pausedUntil = Math.max(breakers[c].pausedUntil, Date.now() + ms); }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Outcome = "SENT" | "FAILED" | "REQUEUED" | "SKIPPED" | "CANCELLED";

interface Claimed { id: string; campaign_id: string; user_id: string; address: string | null; attempt_count: number; max_attempts: number }
interface Check extends Claimed {
  campaign_status: string; kind: Kind; content: MessageContent;
  user_ok: boolean; opted_out: boolean; email: string | null; phone: string | null; email_ok: boolean; phone_ok: boolean; is_admin: boolean;
}

export async function processMessageCampaigns(opts: { budgetMs?: number } = {}): Promise<MessageWorkerResult> {
  const db = await getDataSource();
  const res = blank();
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);

  // Idle path: one cheap query.
  if (!rowsOf(await db.query(`SELECT 1 FROM message_campaigns WHERE status = 'SENDING' LIMIT 1`)).length) return res;

  await reap(res);

  while (Date.now() < deadline) {
    let did = 0;
    did += await runChunk("EMAIL", res);
    did += await runChunk("SMS", res);
    did += await runPush(res, deadline);
    res.completed += await finalize();
    if (did) continue;

    // Nothing could be claimed: either everything is done, or the rest is waiting (retry backoff, a paused channel, or another worker holds it).
    const next = rowsOf<{ wait: number | null; pending: number }>(await db.query(
      `SELECT EXTRACT(EPOCH FROM (min(d.next_attempt_at) - now())) * 1000 AS wait, count(*)::int AS pending
         FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING'
        WHERE d.status = 'PENDING' AND d.expires_at > now()`))[0];
    if (!next.pending) break;
    const pauses = (["EMAIL", "SMS", "PUSH"] as Channel[]).map(paused).filter((x) => x > 0);
    const wait = Math.max(Math.round(Number(next.wait ?? 0)), pauses.length ? Math.min(...pauses) : 0, 250);
    if (wait <= MAX_SLEEP_MS && Date.now() + wait < deadline) { await sleep(wait); continue; }
    res.more = true; res.nextInMs = wait;
    break;
  }
  if (!res.more && Date.now() >= deadline) {
    // Budget ran out with work left: ask to be called again straight away.
    const left = rowsOf(await db.query(`SELECT 1 FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING' WHERE d.status = 'PENDING' LIMIT 1`));
    if (left.length) { res.more = true; res.nextInMs = 1000; }
  }
  return res;
}

// ── housekeeping ──
async function reap(res: MessageWorkerResult): Promise<void> {
  const db = await getDataSource();
  const stuck = rowsOf<{ id: string }>(await db.query(
    `UPDATE message_deliveries SET
        status = CASE WHEN channel = 'PUSH' THEN 'PENDING' ELSE 'FAILED' END,
        error_kind = CASE WHEN channel = 'PUSH' THEN NULL ELSE 'UNKNOWN' END,
        last_error = CASE WHEN channel = 'PUSH' THEN last_error ELSE 'The worker stopped before the result was recorded. It may or may not have been sent, so it was not retried automatically.' END,
        next_attempt_at = now(), processing_started_at = NULL, updated_at = now()
      WHERE id IN (SELECT id FROM message_deliveries WHERE status = 'SENDING' AND processing_started_at < now() - ($1 || ' seconds')::interval FOR UPDATE SKIP LOCKED)
      RETURNING id`, [String(STUCK_AFTER_SECONDS)]));
  res.reaped = stuck.length;
  const expired = rowsOf<{ id: string }>(await db.query(
    `UPDATE message_deliveries SET status = 'CANCELLED', last_error = 'Not sent in time, so it was dropped rather than arrive late', updated_at = now()
      WHERE id IN (SELECT d.id FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING'
                    WHERE d.status = 'PENDING' AND d.expires_at <= now() FOR UPDATE OF d SKIP LOCKED)
      RETURNING id`));
  res.expired = expired.length;
}

/** Marks campaigns with nothing left to do as COMPLETED. Row locks make this safe against a simultaneous retry or cancel. */
async function finalize(): Promise<number> {
  const db = await getDataSource();
  return db.transaction(async (m) => {
    const ids = rowsOf<{ id: string }>(await m.query(`SELECT id FROM message_campaigns WHERE status = 'SENDING' FOR UPDATE SKIP LOCKED`)).map((r) => r.id);
    if (!ids.length) return 0;
    const done = rowsOf<{ id: string }>(await m.query(
      `UPDATE message_campaigns c SET status = 'COMPLETED', finished_at = now(), updated_at = now()
        WHERE c.id = ANY($1::uuid[]) AND c.status = 'SENDING'
          AND NOT EXISTS (SELECT 1 FROM message_deliveries d WHERE d.campaign_id = c.id AND d.status IN ('PENDING','SENDING'))
        RETURNING c.id`, [ids]));
    return done.length;
  });
}

// ── writing outcomes ──
async function settle(id: string, o: { status: "SENT" | "FAILED" | "SKIPPED" | "CANCELLED"; kind?: string; error?: string; attempts?: number; ref?: string | null; units?: number | null }): Promise<void> {
  const db = await getDataSource();
  // A send that finished after the reaper gave up on it still records the truth (it WAS sent).
  const guard = o.status === "SENT" ? `(status = 'SENDING' OR (status = 'FAILED' AND error_kind = 'UNKNOWN'))` : `status = 'SENDING'`;
  await db.query(
    `UPDATE message_deliveries SET status = $2::varchar, error_kind = $3::varchar, last_error = $4::varchar, attempt_count = COALESCE($5::smallint, attempt_count), provider_ref = $6::varchar, units = $7::smallint,
            sent_at = CASE WHEN $2::varchar = 'SENT' THEN now() END, processing_started_at = NULL, updated_at = now() WHERE id = $1 AND ${guard}`,
    [id, o.status, o.kind ?? null, o.error?.slice(0, 300) ?? null, o.attempts ?? null, o.ref?.slice(0, 100) ?? null, o.units ?? null]);
}

async function requeue(row: Claimed, error: string): Promise<"FAILED" | "REQUEUED"> {
  const db = await getDataSource();
  const attempt = row.attempt_count + 1;
  if (attempt >= row.max_attempts) {
    await settle(row.id, { status: "FAILED", kind: "TRANSIENT", error: `Gave up after ${attempt} tries: ${error}`, attempts: attempt });
    return "FAILED";
  }
  const delay = BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)];
  await db.query(
    `UPDATE message_deliveries SET status = 'PENDING', error_kind = 'TRANSIENT', last_error = $2, attempt_count = $3,
            next_attempt_at = now() + ($4 || ' seconds')::interval, processing_started_at = NULL, updated_at = now() WHERE id = $1 AND status = 'SENDING'`,
    [row.id, error.slice(0, 300), attempt, String(delay)]);
  return "REQUEUED";
}

// ── email and SMS ──
async function runChunk(channel: "EMAIL" | "SMS", res: MessageWorkerResult): Promise<number> {
  if (paused(channel) > 0) return 0;
  const db = await getDataSource();

  // The provider must be usable at all; otherwise pause instead of failing people one by one.
  try { if (channel === "EMAIL") getEmailProvider(); else getSmsProvider(); }
  catch (e) { pauseFor(channel, 5 * 60_000); console.error(`[messages] ${channel} provider is not usable:`, e instanceof Error ? e.message : e); return 0; }

  const rows = rowsOf<Claimed>(await db.query(
    `WITH due AS (
       SELECT d.id FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING'
        WHERE d.channel = $1 AND d.status = 'PENDING' AND d.next_attempt_at <= now() AND d.expires_at > now()
        ORDER BY d.next_attempt_at, d.id LIMIT $2 FOR UPDATE OF d SKIP LOCKED)
     UPDATE message_deliveries d SET status = 'SENDING', processing_started_at = now(), updated_at = now() FROM due WHERE d.id = due.id
     RETURNING d.id, d.campaign_id, d.user_id, d.address, d.attempt_count, d.max_attempts`, [channel, CHUNK[channel]]));
  if (!rows.length) return 0;

  const checks = rowsOf<Check>(await db.query(
    `SELECT d.id, d.campaign_id, d.user_id, d.address, d.attempt_count, d.max_attempts, c.status AS campaign_status, c.kind, c.content,
            (u.status = 'ACTIVE' AND u.deleted_at IS NULL) AS user_ok, (u.marketing_opt_out_at IS NOT NULL) AS opted_out,
            u.email, u.phone, (u.email_verified_at IS NOT NULL) AS email_ok, (u.phone_verified_at IS NOT NULL) AS phone_ok, ${IS_ADMIN} AS is_admin
       FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id JOIN users u ON u.id = d.user_id WHERE d.id = ANY($1::uuid[])`, [rows.map((r) => r.id)]));
  const byId = new Map(checks.map((c) => [c.id, c]));

  const settled = await Promise.allSettled(rows.map(async (row): Promise<Outcome | "UNKNOWN"> => {
    const c = byId.get(row.id);
    if (!c) { await settle(row.id, { status: "SKIPPED", error: "Recipient no longer exists" }); return "SKIPPED"; }
    const skip = skipReason(channel, c);
    if (skip === "CANCELLED") { await settle(row.id, { status: "CANCELLED", error: "The campaign was cancelled before this was sent" }); return "CANCELLED"; }
    if (skip) { await settle(row.id, { status: "SKIPPED", error: SKIP_REASONS[skip] }); return "SKIPPED"; }
    return channel === "EMAIL" ? sendEmail(c) : sendSms(c);
  }));

  let good = 0, bad = 0;
  for (const s of settled) {
    if (s.status === "rejected") { console.error("[messages] outcome not recorded", s.reason instanceof Error ? s.reason.message : s.reason); continue; } // the reaper handles it
    switch (s.value) {
      case "SENT": res.sent[channel] += 1; good += 1; break;
      case "FAILED": res.failed[channel] += 1; bad += 1; break;
      case "UNKNOWN": res.failed[channel] += 1; bad += 1; break;
      case "REQUEUED": res.requeued += 1; bad += 1; break;
      default: res.skipped += 1;
    }
  }
  const attempted = good + bad;
  chunkResult(channel, good > 0, attempted > 0 && bad === attempted);
  return rows.length;
}

function skipReason(channel: "EMAIL" | "SMS", c: Check): string | null {
  if (c.campaign_status !== "SENDING") return "CANCELLED";
  if (!c.user_ok) return "USER_INACTIVE";
  if (c.kind === "PROMOTIONAL" && c.opted_out) return "OPTED_OUT";
  if (channel === "EMAIL") {
    if (!c.email || c.email.toLowerCase() !== (c.address ?? "").toLowerCase()) return "CONTACT_CHANGED";
    if (!c.email_ok) return "EMAIL_NOT_VERIFIED";
  } else {
    if (!c.phone || c.phone !== c.address) return "CONTACT_CHANGED";
    if (!c.phone_ok && !c.is_admin) return "PHONE_NOT_VERIFIED";
  }
  return null;
}

async function sendEmail(c: Check): Promise<Outcome | "UNKNOWN"> {
  const e = c.content.email as EmailContent;
  const promotional = c.kind === "PROMOTIONAL";
  try {
    const t = announcementTemplate({
      subject: e.subject, body: e.body, actionLabel: e.actionLabel, actionUrl: e.actionUrl ? ownUrl(e.actionUrl) : undefined,
      promotional, unsubscribeUrl: promotional ? unsubscribeUrl(c.user_id) : undefined,
    });
    await getEmailProvider().send({ to: c.address as string, subject: t.subject, html: t.html, text: t.text });
    await settle(c.id, { status: "SENT", attempts: c.attempt_count + 1 });
    return "SENT";
  } catch (err) {
    const f = classifyEmailError(err);
    if (f.kind === "PERMANENT") { await settle(c.id, { status: "FAILED", kind: "PERMANENT", error: f.message, attempts: c.attempt_count + 1 }); return "FAILED"; }
    if (f.kind === "UNKNOWN") { await settle(c.id, { status: "FAILED", kind: "UNKNOWN", error: `${f.message}. It may have been delivered, so it was not retried automatically.`, attempts: c.attempt_count + 1 }); return "UNKNOWN"; }
    return requeue(c, f.message);
  }
}

async function sendSms(c: Check): Promise<Outcome | "UNKNOWN"> {
  const s = c.content.sms as SmsContent;
  try {
    const r = await SmsService.sendOnce({ to: c.address as string, body: s.text, type: "notification" });
    await settle(c.id, { status: "SENT", attempts: c.attempt_count + 1, ref: r.providerMessageId ?? null, units: r.segments ?? null });
    return "SENT";
  } catch (err) {
    const e = err instanceof SmsSendError ? err : new SmsSendError(err instanceof Error ? err.message : "SMS failed", true, true);
    const msg = e.message.replace(/\s+/g, " ").slice(0, 250);
    if (!e.retryable) { await settle(c.id, { status: "FAILED", kind: "PERMANENT", error: msg, attempts: c.attempt_count + 1 }); return "FAILED"; }
    if (e.uncertain) { await settle(c.id, { status: "FAILED", kind: "UNKNOWN", error: `${msg}. It may have been delivered, so it was not retried automatically.`, attempts: c.attempt_count + 1 }); return "UNKNOWN"; }
    return requeue(c, msg);
  }
}

// ── push (the in-app notice plus a message to each registered phone or browser) ──
async function runPush(res: MessageWorkerResult, deadline: number): Promise<number> {
  if (paused("PUSH") > 0) return 0;
  const db = await getDataSource();

  const due = rowsOf<{ n: number }>(await db.query(
    `SELECT count(*)::int AS n FROM (SELECT 1 FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING'
      WHERE d.channel = 'PUSH' AND d.status = 'PENDING' AND d.next_attempt_at <= now() AND d.expires_at > now() LIMIT 1) x`))[0].n;
  if (!due) return 0;

  // Do not bury order alerts: hold back while a big batch of device messages is still waiting to go out.
  if (PushService.canDeliver()) {
    const backlog = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM (SELECT 1 FROM push_notifications WHERE event_type = 'ADMIN_MESSAGE' AND status = 'QUEUED' LIMIT ${PUSH_BACKLOG_LIMIT + 1}) x`))[0].n;
    if (backlog > PUSH_BACKLOG_LIMIT) {
      await dispatchQueuedPush({ limit: 200, budgetMs: Math.max(1000, Math.min(5000, deadline - Date.now())) }).catch(() => undefined);
      pauseFor("PUSH", 1000);
      return 1; // progress was made by draining
    }
  }

  const rows = rowsOf<Claimed & { group_type: string }>(await db.query(
    `WITH due AS (
       SELECT d.id FROM message_deliveries d JOIN message_campaigns c ON c.id = d.campaign_id AND c.status = 'SENDING'
        WHERE d.channel = 'PUSH' AND d.status = 'PENDING' AND d.next_attempt_at <= now() AND d.expires_at > now()
        ORDER BY d.campaign_id, d.next_attempt_at, d.id LIMIT ${PUSH_CLAIM} FOR UPDATE OF d SKIP LOCKED)
     UPDATE message_deliveries d SET status = 'SENDING', processing_started_at = now(), updated_at = now() FROM due WHERE d.id = due.id
     RETURNING d.id, d.campaign_id, d.user_id, d.group_type, d.attempt_count, d.max_attempts`));
  if (!rows.length) return 0;

  const byCampaign = new Map<string, typeof rows>();
  for (const r of rows) byCampaign.set(r.campaign_id, [...(byCampaign.get(r.campaign_id) ?? []), r]);

  let good = 0, bad = 0;
  for (const [campaignId, group] of byCampaign) {
    try {
      const camp = rowsOf<{ status: string; kind: Kind; content: MessageContent }>(await db.query(`SELECT status, kind, content FROM message_campaigns WHERE id = $1`, [campaignId]))[0];
      const ids = group.map((g) => g.id);
      if (!camp || camp.status !== "SENDING") {
        await db.query(`UPDATE message_deliveries SET status = 'CANCELLED', last_error = 'The campaign was cancelled before this was sent', processing_started_at = NULL, updated_at = now() WHERE id = ANY($1::uuid[]) AND status = 'SENDING'`, [ids]);
        res.skipped += group.length; continue;
      }
      const push = camp.content.push as PushContent;
      const okUsers = new Set(rowsOf<{ id: string }>(await db.query(
        `SELECT u.id FROM users u WHERE u.id = ANY($1::uuid[]) AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND ($2::boolean = false OR u.marketing_opt_out_at IS NULL)`,
        [group.map((g) => g.user_id), camp.kind === "PROMOTIONAL"])).map((r) => r.id));
      const go = group.filter((g) => okUsers.has(g.user_id));
      const skip = group.filter((g) => !okUsers.has(g.user_id));
      if (skip.length) {
        await db.query(`UPDATE message_deliveries SET status = 'SKIPPED', last_error = $2, processing_started_at = NULL, updated_at = now() WHERE id = ANY($1::uuid[]) AND status = 'SENDING'`,
          [skip.map((g) => g.id), SKIP_REASONS[camp.kind === "PROMOTIONAL" ? "OPTED_OUT" : "USER_INACTIVE"]]);
        res.skipped += skip.length;
      }
      if (!go.length) continue;
      // One transaction: the in-app notice and the device messages are created together with the SENT marks, so a crash leaves nothing half done.
      // notify() is idempotent per (campaign, person), so a re-run after a crash cannot double-notify.
      await db.transaction(async (m) => {
        await notify(m, {
          type: NotificationType.ADMIN_MESSAGE, userIds: go.map((g) => g.user_id), title: push.title, body: push.body, url: push.url || "/",
          data: { campaignId, kind: camp.kind }, dedupeKey: `admin-message:${campaignId}`,
          push: { urgency: camp.kind === "PROMOTIONAL" ? "low" : "normal", ttlSeconds: 24 * 3600 },
        });
        await m.query(`UPDATE message_deliveries SET status = 'SENT', sent_at = now(), attempt_count = attempt_count + 1, error_kind = NULL, last_error = NULL, processing_started_at = NULL, updated_at = now()
                        WHERE id = ANY($1::uuid[]) AND status = 'SENDING'`, [go.map((g) => g.id)]);
      });
      res.sent.PUSH += go.length; good += go.length;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "push queue failed";
      console.error("[messages] push chunk failed:", msg);
      for (const g of group) {
        const o = await requeue(g, "Could not queue the notification; will retry").catch(() => "FAILED" as const);
        if (o === "FAILED") res.failed.PUSH += 1; else res.requeued += 1;
        bad += 1;
      }
    }
  }
  chunkResult("PUSH", good > 0, good === 0 && bad > 0);
  if (good && PushService.canDeliver()) await dispatchQueuedPush({ limit: 200, budgetMs: Math.max(1000, Math.min(5000, deadline - Date.now())) }).catch(() => undefined);
  return rows.length;
}
