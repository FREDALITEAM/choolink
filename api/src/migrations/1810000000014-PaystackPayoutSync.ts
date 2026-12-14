import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Real payout and refund-deduction figures from Paystack, and an honest debt rule.
 *  - paystack_settlements / paystack_settlement_payments: a copy of what Paystack reports (kept fresh by the cron job), so dashboards never guess.
 *  - refunds.paystack_*: what Paystack says it took back for a refund (fully_deducted / deducted_amount). A vendor only owes money when Paystack
 *    did NOT take their share back itself (see RefundService.complete). debt_status records how the debt was decided.
 *  - ledger type VENDOR_RECOVERY_WAIVED: an administrator forgave (part of) a debt, with a reason (the ledger is append-only, so it is a new entry).
 *  - vendors.is_test_vendor: payout problems of test stores are not alerted.
 */
export class PaystackPayoutSync1810000000014 implements MigrationInterface {
  name = "PaystackPayoutSync1810000000014";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE paystack_settlements (
      paystack_id bigint PRIMARY KEY,
      vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
      subaccount_code varchar(40),
      is_main_account boolean NOT NULL DEFAULT false,
      subaccount_active boolean,
      subaccount_verified boolean,
      status varchar(16) NOT NULL,
      total_pesewas bigint NOT NULL DEFAULT 0,
      deductions_pesewas bigint NOT NULL DEFAULT 0,
      effective_pesewas bigint NOT NULL DEFAULT 0,
      fees_pesewas bigint NOT NULL DEFAULT 0,
      settlement_date timestamptz,
      paystack_created_at timestamptz,
      first_seen_at timestamptz NOT NULL DEFAULT now(),
      last_synced_at timestamptz NOT NULL DEFAULT now(),
      became_success_at timestamptz,
      payments_synced_at timestamptz,
      blocked_alerted_at timestamptz,
      CONSTRAINT "CHK_paystack_settlements_amounts" CHECK (total_pesewas >= 0 AND deductions_pesewas >= 0 AND effective_pesewas >= 0)
    )`);
    await q.query(`CREATE INDEX "IDX_paystack_settlements_vendor" ON paystack_settlements (vendor_id, settlement_date DESC)`);
    await q.query(`CREATE INDEX "IDX_paystack_settlements_status" ON paystack_settlements (status, settlement_date)`);
    await q.query(`CREATE TABLE paystack_settlement_payments (
      settlement_id bigint NOT NULL REFERENCES paystack_settlements(paystack_id) ON DELETE CASCADE,
      reference varchar(80) NOT NULL,
      payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
      PRIMARY KEY (settlement_id, reference)
    )`);
    await q.query(`CREATE INDEX "IDX_paystack_settlement_payments_ref" ON paystack_settlement_payments (reference)`);
    await q.query(`CREATE INDEX "IDX_paystack_settlement_payments_payment" ON paystack_settlement_payments (payment_id)`);

    await q.query(`CREATE TABLE paystack_sync_state (
      key varchar(40) PRIMARY KEY,
      ok_at timestamptz,
      error varchar(300),
      error_at timestamptz
    )`);

    await q.query(`ALTER TABLE refunds
      ADD COLUMN paystack_deducted_pesewas int,
      ADD COLUMN paystack_fully_deducted boolean,
      ADD COLUMN paystack_status varchar(20),
      ADD COLUMN paystack_checked_at timestamptz,
      ADD COLUMN debt_status varchar(16),
      ADD COLUMN debt_pesewas int NOT NULL DEFAULT 0,
      ADD COLUMN debt_note varchar(300),
      ADD COLUMN fee_kept_pesewas int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_debt_status" CHECK (debt_status IS NULL OR debt_status IN ('NONE','CHARGED','NEEDS_REVIEW'))`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_debt_amount" CHECK (debt_pesewas >= 0)`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_fee_kept" CHECK (fee_kept_pesewas >= 0)`);
    await q.query(`CREATE INDEX "IDX_refunds_debt_review" ON refunds (debt_status) WHERE debt_status = 'NEEDS_REVIEW'`);

    // One DUE entry per refund was too strict: a debt decided later (when Paystack's figures arrive) is a second entry. Other types stay one per refund,
    // and a DUE entry can never be written twice with the same note.
    await q.query(`DROP INDEX "UQ_ledger_refund_type"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_ledger_refund_type" ON ledger_entries (refund_id, entry_type) WHERE refund_id IS NOT NULL AND entry_type <> 'VENDOR_RECOVERY_DUE'`);
    await q.query(`CREATE UNIQUE INDEX "UQ_ledger_refund_due" ON ledger_entries (refund_id, COALESCE(note, '')) WHERE refund_id IS NOT NULL AND entry_type = 'VENDOR_RECOVERY_DUE'`);

    await q.query(`ALTER TABLE vendors ADD COLUMN is_test_vendor boolean NOT NULL DEFAULT false`);

    await q.query(`ALTER TABLE ledger_entries DROP CONSTRAINT "CHK_ledger_type"`);
    await q.query(`ALTER TABLE ledger_entries ADD CONSTRAINT "CHK_ledger_type" CHECK (entry_type IN
      ('CUSTOMER_PAYMENT','PLATFORM_COMMISSION','RECOVERY_DEDUCTED','VENDOR_SHARE','PROVIDER_FEE','REFUND','COMMISSION_REVERSED','VENDOR_RECOVERY_DUE','VENDOR_RECOVERY_SETTLED',
       'SERVICE_FEE','SERVICE_FEE_REVERSED','VENDOR_RECOVERY_WAIVED'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM ledger_entries WHERE entry_type = 'VENDOR_RECOVERY_WAIVED') THEN
        RAISE EXCEPTION 'Cannot revert: debts have already been waived and recorded in the ledger';
      END IF; END $$`);
    await q.query(`ALTER TABLE ledger_entries DROP CONSTRAINT "CHK_ledger_type"`);
    await q.query(`ALTER TABLE ledger_entries ADD CONSTRAINT "CHK_ledger_type" CHECK (entry_type IN
      ('CUSTOMER_PAYMENT','PLATFORM_COMMISSION','RECOVERY_DEDUCTED','VENDOR_SHARE','PROVIDER_FEE','REFUND','COMMISSION_REVERSED','VENDOR_RECOVERY_DUE','VENDOR_RECOVERY_SETTLED',
       'SERVICE_FEE','SERVICE_FEE_REVERSED'))`);
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM ledger_entries WHERE entry_type = 'VENDOR_RECOVERY_DUE' AND refund_id IS NOT NULL GROUP BY refund_id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Cannot revert: a refund has more than one debt entry';
      END IF; END $$`);
    await q.query(`DROP INDEX IF EXISTS "UQ_ledger_refund_due"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_ledger_refund_type"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_ledger_refund_type" ON ledger_entries (refund_id, entry_type) WHERE refund_id IS NOT NULL`);
    await q.query(`ALTER TABLE vendors DROP COLUMN IF EXISTS is_test_vendor`);
    await q.query(`DROP INDEX IF EXISTS "IDX_refunds_debt_review"`);
    await q.query(`ALTER TABLE refunds DROP CONSTRAINT IF EXISTS "CHK_refunds_debt_amount", DROP CONSTRAINT IF EXISTS "CHK_refunds_fee_kept", DROP CONSTRAINT IF EXISTS "CHK_refunds_debt_status"`);
    await q.query(`ALTER TABLE refunds DROP COLUMN IF EXISTS paystack_deducted_pesewas, DROP COLUMN IF EXISTS paystack_fully_deducted, DROP COLUMN IF EXISTS paystack_status,
      DROP COLUMN IF EXISTS paystack_checked_at, DROP COLUMN IF EXISTS debt_status, DROP COLUMN IF EXISTS debt_pesewas, DROP COLUMN IF EXISTS debt_note, DROP COLUMN IF EXISTS fee_kept_pesewas`);
    await q.query(`DROP TABLE IF EXISTS paystack_sync_state`);
    await q.query(`DROP TABLE IF EXISTS paystack_settlement_payments`);
    await q.query(`DROP TABLE IF EXISTS paystack_settlements`);
  }
}
