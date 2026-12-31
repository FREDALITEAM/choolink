import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { runAfterResponse } from "@/lib/runAfterResponse";
import { PushService } from "./push.service";
import { PushSendError } from "./pushProvider";

// The first retry is quick (most failures are a blip), later ones back off. A Retry-After from the push service always wins.
const BACKOFF_SECONDS = [5, 30, 120, 600, 1800];
const STUCK_AFTER_SECONDS = 120;
const CONCURRENCY = 20;
/** Web push payloads must fit in ~4 KB once encrypted; stay well below so a long body or big `data` can never make the push service reject it. */
const MAX_PAYLOAD_BYTES = 3000;
const DEFAULT_BUDGET_MS = 25_000;
const MAX_FAILURES_BEFORE_DEACTIVATE = 10;

export interface PushDispatchResult { claimed: number; sent: number; requeued: number; failed: number; skipped: number; deactivated: number; reaped: number }

interface Claimed {
  id: string; subscription_id: string; user_id: string; title: string; body: string; url: string;
  data: Record<string, unknown>; topic: string | null; urgency: "very-low" | "low" | "normal" | "high"; ttl_seconds: number;
  attempt_count: number; max_attempts: number; created_at: Date;
  notification_id: string; notification_type: string; notification_vendor_id: string | null;
  notification_created_at: Date | string | null;
  endpoint: string; p256dh: string; auth: string;
  ok: boolean; skip_reason: string | null;
}

const SQL_CLAIM = `
  WITH due AS (
    SELECT id FROM push_notifications
     WHERE status = 'QUEUED' AND next_attempt_at <= now() AND attempt_count < max_attempts
     ORDER BY CASE urgency WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at
     LIMIT $1 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE push_notifications n SET status = 'SENDING', processing_started_at = now(), updated_at = now()
      FROM due WHERE n.id = due.id
    RETURNING n.*
  )
  SELECT c.id, c.subscription_id, c.user_id, c.notification_id, c.event_type AS notification_type,
         n.vendor_id AS notification_vendor_id, n.created_at AS notification_created_at,
         c.title, c.body, c.url, c.data, c.topic, c.urgency, c.ttl_seconds,
         c.attempt_count, c.max_attempts, c.created_at, ps.endpoint, ps.p256dh, ps.auth,
         (ps.is_active AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND (us.id IS NULL OR (us.revoked_at IS NULL AND us.expires_at > now()))
           AND (ps.expires_at IS NULL OR ps.expires_at > now())) AS ok,
         CASE WHEN NOT ps.is_active THEN 'DEVICE_INACTIVE'
              WHEN u.status <> 'ACTIVE' OR u.deleted_at IS NOT NULL THEN 'USER_INACTIVE'
              WHEN us.id IS NOT NULL AND (us.revoked_at IS NOT NULL OR us.expires_at <= now()) THEN 'SESSION_ENDED'
              WHEN ps.expires_at IS NOT NULL AND ps.expires_at <= now() THEN 'DEVICE_EXPIRED' END AS skip_reason
    FROM claimed c
    JOIN push_subscriptions ps ON ps.id = c.subscription_id
    JOIN users u ON u.id = c.user_id
    LEFT JOIN notifications n ON n.id = c.notification_id
    LEFT JOIN user_sessions us ON us.id = ps.session_id`;

/**
 * Worker for the push outbox (same design as the SMS outbox worker).
 *  1. Re-queues rows stuck in SENDING (worker died mid-send).
 *  2. Claims due rows with FOR UPDATE SKIP LOCKED in one statement, so concurrent workers never share a row.
 *  3. Re-checks, at send time, that the device, user and login session are still valid; otherwise the row is SKIPPED.
 *  4. Sends outside any DB transaction, with bounded concurrency. GONE deactivates the device, REJECTED is final,
 *     TRANSIENT retries with back-off (honouring Retry-After).
 * While push is misconfigured (no VAPID keys) rows simply wait in the queue and in-app notifications still work.
 */
export async function dispatchQueuedPush(opts: { limit?: number; budgetMs?: number } = {}): Promise<PushDispatchResult> {
  const result: PushDispatchResult = { claimed: 0, sent: 0, requeued: 0, failed: 0, skipped: 0, deactivated: 0, reaped: 0 };
  if (!PushService.canDeliver()) return result;
  const db = await getDataSource();
  const limit = opts.limit ?? 200;
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);

  result.reaped = await reapStuck();

  // Claim a small chunk, send it, then claim again. Rows are only marked SENDING when they are about to be sent (never parked behind a
  // long queue, so the stuck-row reaper cannot hand them to another worker and cause a duplicate), and every chunk is re-ranked, so a
  // new high-priority message (order accepted, ready, new order for a vendor) jumps ahead of anything older and less urgent.
  const provider = PushService.provider();
  while (result.claimed < limit && Date.now() < deadline) {
    const rows = (await db.query(SQL_CLAIM, [Math.min(CONCURRENCY, limit - result.claimed)])) as Claimed[];
    if (!rows.length) break;
    result.claimed += rows.length;
    const settled = await Promise.allSettled(rows.map((r) => processOne(r, provider)));
    for (const [i, o] of settled.entries()) {
      if (o.status === "rejected") { // the outcome could not be recorded; the reaper re-queues the row, nothing is lost
        console.error("push outcome not recorded", rows[i].id, o.reason instanceof Error ? o.reason.message : o.reason);
        continue;
      }
      result[o.value.kind] += 1;
      if (o.value.deactivated) result.deactivated += 1;
    }
  }
  return result;
}

/** Push payload, always inside the size limit: if it is too big, `data` is dropped first, then the body is shortened. */
export function buildPushPayload(
  row: Pick<
    Claimed,
    | "id"
    | "notification_id"
    | "notification_type"
    | "notification_vendor_id"
    | "notification_created_at"
    | "title"
    | "body"
    | "url"
    | "topic"
    | "urgency"
    | "data"
  >,
): string {
  const make = (body: string, data: Record<string, unknown> | undefined) =>
    JSON.stringify({
      v: 1,
      id: row.notification_id,
      type: row.notification_type,
      vendorId: row.notification_vendor_id,
      createdAt: row.notification_created_at
        ? new Date(row.notification_created_at).toISOString()
        : new Date().toISOString(),
      title: row.title,
      body,
      url: row.url,
      tag: row.topic ?? undefined,
      urgency: row.urgency,
      data,
    });
  let payload = make(row.body, row.data);
  if (Buffer.byteLength(payload) <= MAX_PAYLOAD_BYTES) return payload;
  payload = make(row.body, undefined);
  let body = row.body;
  while (Buffer.byteLength(payload) > MAX_PAYLOAD_BYTES && body.length > 20) { body = body.slice(0, Math.floor(body.length * 0.8)); payload = make(body, undefined); }
  return payload;
}

async function processOne(row: Claimed, provider: ReturnType<typeof PushService.provider>): Promise<{ kind: "sent" | "requeued" | "failed" | "skipped"; deactivated?: boolean }> {
  const db = await getDataSource();

  if (!row.ok) {
    await db.query(`UPDATE push_notifications SET status='SKIPPED', processing_started_at=NULL, next_attempt_at=NULL, last_error_code=$2, updated_at=now() WHERE id=$1`, [row.id, row.skip_reason ?? "NOT_DELIVERABLE"]);
    return { kind: "skipped" };
  }
  // A message that waited longer than its TTL is no longer useful (and the push service would drop it anyway).
  if (Date.now() - new Date(row.created_at).getTime() > row.ttl_seconds * 1000) {
    await db.query(`UPDATE push_notifications SET status='SKIPPED', processing_started_at=NULL, next_attempt_at=NULL, last_error_code='EXPIRED', updated_at=now() WHERE id=$1`, [row.id]);
    return { kind: "skipped" };
  }

  const attempt = row.attempt_count + 1;
  const payload = buildPushPayload(row);
  try {
    await provider.send(
      { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth },
      { payload, ttlSeconds: Math.max(60, row.ttl_seconds), urgency: row.urgency, topic: row.topic ?? undefined },
    );
    await db.query(
      `WITH n AS (UPDATE push_notifications SET status='SENT', attempt_count=$2, last_attempt_at=now(), sent_at=now(), next_attempt_at=NULL,
                    processing_started_at=NULL, last_error_code=NULL, last_error_message=NULL, updated_at=now() WHERE id=$1 RETURNING subscription_id)
       UPDATE push_subscriptions SET failure_count=0, last_success_at=now(), last_error=NULL, updated_at=now() WHERE id=(SELECT subscription_id FROM n)`,
      [row.id, attempt],
    );
    return { kind: "sent" };
  } catch (err) {
    const e = err instanceof PushSendError ? err : new PushSendError(err instanceof Error ? err.message : "Unknown error", "TRANSIENT");
    const message = e.message.slice(0, 300);
    const code = (e.statusCode ? `HTTP_${e.statusCode}` : e.kind).slice(0, 40);

    if (e.kind === "GONE") {
      await db.query(
        `WITH d AS (UPDATE push_subscriptions SET is_active=false, failure_count=failure_count+1, last_failure_at=now(), last_error=$3, updated_at=now() WHERE id=$2 RETURNING id)
         UPDATE push_notifications SET status = CASE WHEN id=$1 THEN 'FAILED' ELSE 'SKIPPED' END, attempt_count = CASE WHEN id=$1 THEN $4 ELSE attempt_count END,
                last_attempt_at = CASE WHEN id=$1 THEN now() ELSE last_attempt_at END, processing_started_at=NULL, next_attempt_at=NULL, last_error_code=$5, last_error_message=$3, updated_at=now()
          WHERE subscription_id=$2 AND (id=$1 OR status='QUEUED')`,
        [row.id, row.subscription_id, message, attempt, code],
      );
      return { kind: "failed", deactivated: true };
    }

    const willRetry = e.kind === "TRANSIENT" && attempt < row.max_attempts;
    const delay = Math.max(e.retryAfterSeconds ?? 0, BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)]);
    await db.query(
      `UPDATE push_notifications SET status=$2, attempt_count=$3, last_attempt_at=now(), processing_started_at=NULL,
              next_attempt_at = CASE WHEN $2::varchar = 'QUEUED' THEN now() + ($4 || ' seconds')::interval END, last_error_code=$5, last_error_message=$6, updated_at=now() WHERE id=$1`,
      [row.id, willRetry ? "QUEUED" : "FAILED", attempt, String(delay), code, message],
    );
    const sub = rowsOf<{ is_active: boolean }>(await db.query(
      `UPDATE push_subscriptions SET failure_count=failure_count+1, last_failure_at=now(), last_error=$2,
              is_active = CASE WHEN failure_count+1 >= $3 THEN false ELSE is_active END, updated_at=now()
        WHERE id=$1 RETURNING is_active`, [row.subscription_id, message, MAX_FAILURES_BEFORE_DEACTIVATE]));
    return { kind: willRetry ? "requeued" : "failed", deactivated: sub[0] ? !sub[0].is_active : false };
  }
}

/** Rows whose worker disappeared mid-send go back to the queue (a duplicate push is better than a lost one). */
async function reapStuck(): Promise<number> {
  const db = await getDataSource();
  const rows = rowsOf<{ id: string }>(await db.query(
    `UPDATE push_notifications SET status = CASE WHEN attempt_count + 1 < max_attempts THEN 'QUEUED' ELSE 'FAILED' END,
            attempt_count = attempt_count + 1, processing_started_at = NULL,
            next_attempt_at = CASE WHEN attempt_count + 1 < max_attempts THEN now() END,
            last_error_code = 'STUCK', last_error_message = 'Worker stopped before recording the outcome', updated_at = now()
      WHERE id IN (SELECT id FROM push_notifications WHERE status='SENDING' AND processing_started_at < now() - ($1 || ' seconds')::interval FOR UPDATE SKIP LOCKED)
      RETURNING id`, [String(STUCK_AFTER_SECONDS)]));
  return rows.length;
}

/** Sends what was just queued, right after the business transaction commits, without delaying the response and surviving its end. */
export function triggerPushDispatch(): void {
  if (!PushService.canDeliver()) return;
  runAfterResponse("triggerPushDispatch", () => dispatchQueuedPush({ limit: 100 }));
}

/** How far behind the queue is (for the cron response and monitoring): rows due now and how long the oldest has been waiting. */
export async function pushBacklog(): Promise<{ due: number; oldestDueSeconds: number }> {
  const db = await getDataSource();
  const r = rowsOf<{ due: number; age: number }>(await db.query(
    `SELECT count(*)::int AS due, COALESCE(EXTRACT(EPOCH FROM now() - min(next_attempt_at)), 0)::int AS age FROM push_notifications WHERE status = 'QUEUED' AND next_attempt_at <= now()`))[0];
  return { due: r.due, oldestDueSeconds: Math.max(0, r.age) };
}

/** Housekeeping: finished rows are kept briefly for support, then removed; dead devices are removed later still. */
export async function purgePushData(): Promise<{ notifications: number; subscriptions: number }> {
  const db = await getDataSource();
  const n = rowsOf<{ id: string }>(await db.query(`DELETE FROM push_notifications WHERE status IN ('SENT','FAILED','SKIPPED') AND created_at < now() - interval '30 days' RETURNING id`));
  const s = rowsOf<{ id: string }>(await db.query(`DELETE FROM push_subscriptions WHERE (NOT is_active AND updated_at < now() - interval '30 days') OR (expires_at IS NOT NULL AND expires_at < now() - interval '30 days') RETURNING id`));
  return { notifications: n.length, subscriptions: s.length };
}
