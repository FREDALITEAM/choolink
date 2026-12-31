import { ExpenseService } from "@/modules/finance/expense.service";
import { SettingChangeService } from "@/modules/platform-setting/setting-change.service";
import { processMessageCampaigns } from "@/modules/message/message.worker";
import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { exclusively } from "@/lib/cron/exclusive";
import { flushStorageDeletes } from "@/lib/storage/deleteQueue";
import { dispatchQueuedSms, smsBacklog } from "@/lib/notifications/smsDispatcher";
import { dispatchQueuedPush, purgePushData, pushBacklog } from "@/lib/push/pushDispatcher";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { GroupOrderService } from "@/modules/group/groupOrder.service";
import { OrderService } from "@/modules/order/order.service";
import { PaymentService } from "@/modules/payment/payment.service";
import { ReliabilityService } from "@/modules/vendor/reliability.service";
import { PaystackSyncService } from "@/modules/payment/paystackSync.service";
import { RefundService } from "@/modules/payment/refund.service";

/**
 * Background jobs. Order matters in `tick`: payments are settled first (so a just-paid order is never expired), then time-outs,
 * then refunds created by those time-outs are sent, then the outboxes are flushed.
 */
export type JobName = "payments-reconcile" | "acceptance-timeout" | "expire-unpaid" | "group-orders" | "refunds" | "vendor-debt" | "vendor-reliability" | "paystack-sync" | "sms-dispatch" | "push-dispatch" | "admin-messages" | "finance" | "storage-cleanup" | "purge";
export const JOB_NAMES: readonly JobName[] = ["payments-reconcile", "acceptance-timeout", "expire-unpaid", "group-orders", "refunds", "vendor-debt", "vendor-reliability", "paystack-sync", "sms-dispatch", "push-dispatch", "admin-messages", "finance", "storage-cleanup", "purge"];

const count = (r: unknown) => (Array.isArray(r) ? Number(r[1] ?? 0) : 0); // pg driver returns [rows, affected] for DELETE/UPDATE

/** Housekeeping does not need to run every tick: once about every day is plenty (and every skipped run is one less thing waking the database). */
const PURGE_EVERY_HOURS = 23;

async function purge(force: boolean) {
  const db = await getDataSource();
  if (!force) {
    const last = rowsOf<{ due: boolean }>(await db.query(`SELECT COALESCE(ok_at <= now() - make_interval(hours => $2::int), true) AS due FROM paystack_sync_state WHERE key = $1`, ["purge", PURGE_EVERY_HOURS]))[0];
    if (last && !last.due) return { skipped: `already ran in the last ${PURGE_EVERY_HOURS} hours` };
  }
  const tokens = await db.query(`DELETE FROM user_tokens WHERE expires_at < now() - interval '7 days' OR (used_at IS NOT NULL AND used_at < now() - interval '7 days') OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days')`);
  const sessions = await db.query(`DELETE FROM user_sessions WHERE expires_at < now() - interval '30 days' OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')`);
  const otps = await db.query(`DELETE FROM user_otps WHERE created_at < now() - interval '2 days'`);
  // Read in-app notifications are kept 90 days, unread ones 180 days.
  const notes = await db.query(`DELETE FROM notifications WHERE (read_at IS NOT NULL AND created_at < now() - interval '90 days') OR created_at < now() - interval '180 days'`);
  // One-time codes inside sent SMS are useless after delivery: the text is blanked after a day, the row (who/when/status) stays.
  const otpSms = await db.query(`UPDATE sms_messages SET body = '[code removed]' WHERE kind = 'OTP' AND status IN ('SENT','FAILED','SKIPPED') AND created_at < now() - interval '1 day' AND body <> '[code removed]'`);
  const views = await db.query(`DELETE FROM meal_view_stats WHERE day < (now() AT TIME ZONE 'Africa/Accra')::date - 400`);
  // Sign-ups never confirmed by SMS after 7 days are closed: their phone number and e-mail become free for their real owners.
  const abandoned = await db.query(`UPDATE users SET deleted_at = now(), email = NULL, email_verified_at = NULL
                                     WHERE status = 'PENDING_VERIFICATION' AND deleted_at IS NULL AND created_at < now() - interval '7 days'`);
  const emailLinks = await db.query(`DELETE FROM email_verifications WHERE expires_at < now() - interval '7 days' OR (used_at IS NOT NULL AND used_at < now() - interval '7 days')`);
  // Per-person delivery rows of finished administrator messages are kept 90 days (the message and its totals stay).
  const deliveries = await db.query(`DELETE FROM message_deliveries WHERE created_at < now() - interval '90 days' AND status NOT IN ('PENDING','SENDING')`);
  const push = await purgePushData();
  const result = {
    tokensDeleted: count(tokens), sessionsDeleted: count(sessions), otpsDeleted: count(otps), notificationsDeleted: count(notes), otpSmsCleared: count(otpSms),
    viewStatsDeleted: count(views), messageDeliveriesDeleted: count(deliveries), abandonedSignupsClosed: count(abandoned), emailLinksDeleted: count(emailLinks), pushNotificationsDeleted: push.notifications, pushSubscriptionsDeleted: push.subscriptions,
  };
  // Written only when something was removed, so an uneventful day leaves no audit row. The time is recorded after the work, so a failed run is tried again on the next tick.
  if (Object.values(result).some((n) => n > 0)) {
    await writeAuditLog({ category: AuditCategory.SYSTEM, action: AuditAction.CRON_PURGE, summary: "Purged expired tokens, sessions, codes and old notifications", newValues: result });
  }
  await db.query(`INSERT INTO paystack_sync_state (key, ok_at) VALUES ('purge', now()) ON CONFLICT (key) DO UPDATE SET ok_at = now()`);
  return result;
}

export const CronService = {
  /** `force` is for one job called on purpose (POST /cron/{job}): it skips a job's own "ran recently" throttle. The tick never forces. */
  run(job: JobName, opts: { force?: boolean } = {}): Promise<Record<string, unknown>> { return exclusively(job, () => this.runJob(job, opts)); },

  async runJob(job: JobName, opts: { force?: boolean } = {}): Promise<Record<string, unknown>> {
    switch (job) {
      case "payments-reconcile": return { ...(await PaymentService.reconcilePending()) };
      case "acceptance-timeout": return { ...(await OrderService.rejectTimedOut()) };
      case "expire-unpaid": return { ...(await OrderService.expireUnpaid()) };
      case "group-orders": return { ...(await GroupOrderService.expireDue()) };
      case "refunds": return { ...(await RefundService.runDue()) };
      case "vendor-debt": return { ...(await VendorDebtService.runDue()) };
      case "vendor-reliability": return { ...(await ReliabilityService.runAlerts()) };
      case "paystack-sync": return { ...(await PaystackSyncService.run()) };
      case "sms-dispatch": return { ...(await dispatchQueuedSms({ limit: 200 })), backlog: await smsBacklog() };
      case "push-dispatch": return { ...(await dispatchQueuedPush({ limit: 500 })), backlog: await pushBacklog() };
      case "finance": return { ...(await ExpenseService.maintain()), settingRequestsExpired: await SettingChangeService.expireDue() };
      case "admin-messages": return { ...(await processMessageCampaigns({ budgetMs: 20_000 })) };
      case "storage-cleanup": return { ...(await flushStorageDeletes(150)) };
      case "purge": return purge(!!opts.force);
    }
  },

  /** Runs every job in order; one failing job never prevents the others from running. */
  async runAll(): Promise<Record<string, { ok: boolean; result?: Record<string, unknown>; error?: string }>> {
    const out: Record<string, { ok: boolean; result?: Record<string, unknown>; error?: string }> = {};
    for (const job of JOB_NAMES) {
      try { out[job] = { ok: true, result: await this.run(job) }; }
      catch (err) { console.error(`Cron job ${job} failed`, err); out[job] = { ok: false, error: err instanceof Error ? err.message : "failed" }; }
    }
    return out;
  },
};
