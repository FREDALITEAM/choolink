import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * "Whoever causes the refund bears Paystack's cost" (refunds.customer_fee_policy = AUTO): when the vendor caused a refund (rejected, cancelled,
 * no answer in time) the vendor bears Paystack's fee on that payment. Paystack sometimes already takes it from the vendor's payout, so the
 * amount is only charged once Paystack's own settlement figures show how much was already taken (see PaystackSyncService).
 *   vendor_fee_pesewas  what the vendor should bear   vendor_fee_status  PENDING (not decided) | CHARGED | BORNE (Paystack already took it) | REVIEW (cannot be decided)
 */
export class VendorRefundFee1810000000015 implements MigrationInterface {
  name = "VendorRefundFee1810000000015";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE refunds ADD COLUMN vendor_fee_pesewas int NOT NULL DEFAULT 0, ADD COLUMN vendor_fee_status varchar(8)`);
    await q.query(`ALTER TABLE refunds ADD CONSTRAINT "CHK_refunds_vendor_fee" CHECK (vendor_fee_pesewas >= 0 AND (vendor_fee_status IS NULL OR vendor_fee_status IN ('PENDING','CHARGED','BORNE','REVIEW')))`);
    await q.query(`CREATE INDEX "IDX_refunds_vendor_fee_open" ON refunds (vendor_fee_status) WHERE vendor_fee_status IN ('PENDING','REVIEW')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_refunds_vendor_fee_open"`);
    await q.query(`ALTER TABLE refunds DROP CONSTRAINT IF EXISTS "CHK_refunds_vendor_fee"`);
    await q.query(`ALTER TABLE refunds DROP COLUMN IF EXISTS vendor_fee_status, DROP COLUMN IF EXISTS vendor_fee_pesewas`);
  }
}
