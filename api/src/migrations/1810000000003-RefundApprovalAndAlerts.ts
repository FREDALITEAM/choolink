import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Refunds are approved by the platform team before money leaves ChooLink, and nobody is left waiting without being told.
 *  - New status PENDING_APPROVAL: the refund is recorded (order rejected, cancelled, timed out, extra payment) but not yet sent to Paystack.
 *    An administrator approves it (-> REQUESTED, sent to Paystack) or records that it was paid by hand. With the setting
 *    refunds.require_approval = false, refunds skip this step and go straight to Paystack as before.
 *  - due_by: the date the payer was promised (created_at + refunds.working_days working days). Used for the overdue reminders.
 *  - approved_by_user_id / approved_at: who let the money go, and when.
 *  - alerts_sent_at: the e-mails (administrators and payer) went out. Claimed once, so they are never sent twice; the cron job sends any
 *    that were missed (e.g. the server restarted right after the commit).
 *  - last_reminded_at: last overdue reminder to administrators (at most one a day).
 * Existing refunds keep their status; old open refunds get a due date from their creation date.
 */
export class RefundApprovalAndAlerts1810000000003 implements MigrationInterface {
  name = "RefundApprovalAndAlerts1810000000003";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE refunds
      ADD COLUMN due_by timestamptz,
      ADD COLUMN approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN approved_at timestamptz,
      ADD COLUMN alerts_sent_at timestamptz,
      ADD COLUMN last_reminded_at timestamptz`);
    await q.query(`ALTER TABLE refunds DROP CONSTRAINT "CHK_refunds_status"`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_status" CHECK (status IN ('PENDING_APPROVAL','REQUESTED','PROCESSING','COMPLETED','FAILED','NEEDS_ATTENTION'))`);
    // Refunds that exist already were alerted the old way; give open ones a due date (3 working days, roughly 5 calendar days).
    await q.query(`UPDATE refunds SET alerts_sent_at = created_at, due_by = CASE WHEN status <> 'COMPLETED' THEN created_at + interval '5 days' END`);
    await q.query(`CREATE INDEX "IDX_refunds_open_due" ON refunds (due_by) WHERE status NOT IN ('COMPLETED')`);
    await q.query(`CREATE INDEX "IDX_refunds_alerts_pending" ON refunds (created_at) WHERE alerts_sent_at IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_refunds_alerts_pending"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_refunds_open_due"`);
    // Not yet approved refunds become ordinary requested refunds again (the old code sends those automatically).
    await q.query(`UPDATE refunds SET status = 'REQUESTED', next_attempt_at = now() WHERE status = 'PENDING_APPROVAL'`);
    await q.query(`ALTER TABLE refunds DROP CONSTRAINT "CHK_refunds_status"`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_status" CHECK (status IN ('REQUESTED','PROCESSING','COMPLETED','FAILED','NEEDS_ATTENTION'))`);
    await q.query(`ALTER TABLE refunds DROP COLUMN last_reminded_at, DROP COLUMN alerts_sent_at, DROP COLUMN approved_at, DROP COLUMN approved_by_user_id, DROP COLUMN due_by`);
  }
}
