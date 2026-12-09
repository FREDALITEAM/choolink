import { getDataSource } from "@/database/data-source";
import { runAfterResponse } from "@/lib/runAfterResponse";
import { SmsService } from "@/lib/sms/sms.service";
import { SmsSendError } from "@/lib/sms/smsProvider";
import { rowsOf } from "@/lib/money/money";

const BACKOFF_SECONDS = [5, 30, 120, 600];
const STUCK_AFTER_SECONDS = 300;
const CONCURRENCY = 10;
const DEFAULT_BUDGET_MS = 25_000;

export interface SmsDispatchResult { claimed: number; sent: number; requeued: number; failed: number; reaped: number }

interface Claimed { id: string; to_phone: string; body: string; kind: "OTP" | "TRANSACTIONAL"; attempt_count: number; max_attempts: number }

/**
 * Worker for the SMS outbox.
 *  1. Re-queues rows stuck in SENDING (worker died mid-send).
 *  2. Claims due rows with FOR UPDATE SKIP LOCKED in one statement, so concurrent workers never share a row. OTPs go first.
 *  3. Sends outside any transaction. SENT means the provider accepted the message (never presented as "delivered").
 *     A timeout whose outcome is unknown is retried for order alerts (a duplicate alert is better than a missed one) but NOT for
 *     one-time codes (two different-looking codes would confuse the person).
 * Safe to call from request handlers (fire-and-forget) and from the cron endpoint.
 */
export async function dispatchQueuedSms(opts: { limit?: number; budgetMs?: number } = {}): Promise<SmsDispatchResult> {
  const db = await getDataSource();
  const result: SmsDispatchResult = { claimed: 0, sent: 0, requeued: 0, failed: 0, reaped: 0 };

  const reaped = rowsOf<{ id: string }>(await db.query(
    `UPDATE sms_messages SET status = CASE WHEN kind = 'TRANSACTIONAL' AND attempt_count + 1 < max_attempts THEN 'QUEUED' ELSE 'FAILED' END,
            attempt_count = attempt_count + 1, processing_started_at = NULL,
            next_attempt_at = CASE WHEN kind = 'TRANSACTIONAL' AND attempt_count + 1 < max_attempts THEN now() END,
            last_error = 'Worker stopped before recording the outcome', updated_at = now()
      WHERE id IN (SELECT id FROM sms_messages WHERE status = 'SENDING' AND processing_started_at < now() - ($1 || ' seconds')::interval FOR UPDATE SKIP LOCKED)
      RETURNING id`, [String(STUCK_AFTER_SECONDS)]));
  result.reaped = reaped.length;

  // Claim a small chunk, send it, claim again (see the push worker): rows are never parked as SENDING behind a long queue, and every chunk
  // is re-ranked so one-time codes and fresh order alerts go first.
  const limit = opts.limit ?? 50;
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  while (result.claimed < limit && Date.now() < deadline) {
    const rows = rowsOf<Claimed>(await db.query(
      `WITH due AS (
         SELECT id FROM sms_messages WHERE status = 'QUEUED' AND next_attempt_at <= now() AND attempt_count < max_attempts
          ORDER BY CASE kind WHEN 'OTP' THEN 0 ELSE 1 END, created_at LIMIT $1 FOR UPDATE SKIP LOCKED)
       UPDATE sms_messages s SET status = 'SENDING', processing_started_at = now(), updated_at = now() FROM due WHERE s.id = due.id
       RETURNING s.id, s.to_phone, s.body, s.kind, s.attempt_count, s.max_attempts`, [Math.min(CONCURRENCY, limit - result.claimed)]));
    if (!rows.length) break;
    result.claimed += rows.length;
    const settled = await Promise.allSettled(rows.map(processOne));
    for (const o of settled) {
      if (o.status === "fulfilled") result[o.value] += 1;
      else console.error("sms outcome not recorded", o.reason instanceof Error ? o.reason.message : o.reason); // the reaper re-queues it
    }
  }
  return result;
}

async function processOne(row: Claimed): Promise<"sent" | "requeued" | "failed"> {
  const db = await getDataSource();
  const attempt = row.attempt_count + 1;
  try {
    const res = await SmsService.sendOnce({ to: row.to_phone, body: row.body, type: row.kind === "OTP" ? "otp" : "notification" });
    await db.query(
      `UPDATE sms_messages SET status = 'SENT', attempt_count = $2, last_attempt_at = now(), sent_at = now(), next_attempt_at = NULL,
              processing_started_at = NULL, provider_message_id = $3, last_error = NULL, updated_at = now() WHERE id = $1`,
      [row.id, attempt, res.providerMessageId?.slice(0, 100) ?? null]);
    return "sent";
  } catch (err) {
    const e = err instanceof SmsSendError ? err : new SmsSendError(err instanceof Error ? err.message : "SMS failed", true, true);
    const retryable = e.retryable && !(row.kind === "OTP" && e.uncertain);
    const willRetry = retryable && attempt < row.max_attempts;
    const delay = BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)];
    await db.query(
      `UPDATE sms_messages SET status = $2, attempt_count = $3, last_attempt_at = now(), processing_started_at = NULL,
              next_attempt_at = CASE WHEN $2::varchar = 'QUEUED' THEN now() + ($4 || ' seconds')::interval END, last_error = $5, updated_at = now() WHERE id = $1`,
      [row.id, willRetry ? "QUEUED" : "FAILED", attempt, String(delay), e.message.slice(0, 300)]);
    return willRetry ? "requeued" : "failed";
  }
}

/** Sends what was just queued, right after the business transaction commits, without delaying the response and surviving its end. */
export function triggerSmsDispatch(): void {
  runAfterResponse("triggerSmsDispatch", () => dispatchQueuedSms({ limit: 50 }));
}

/** How far behind the queue is (for the cron response and monitoring). */
export async function smsBacklog(): Promise<{ due: number; oldestDueSeconds: number }> {
  const db = await getDataSource();
  const r = rowsOf<{ due: number; age: number }>(await db.query(
    `SELECT count(*)::int AS due, COALESCE(EXTRACT(EPOCH FROM now() - min(next_attempt_at)), 0)::int AS age FROM sms_messages WHERE status = 'QUEUED' AND next_attempt_at <= now()`))[0];
  return { due: r.due, oldestDueSeconds: Math.max(0, r.age) };
}
