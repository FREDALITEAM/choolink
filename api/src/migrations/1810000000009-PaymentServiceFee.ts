import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * "Who pays the Paystack fee" (platform settings payments.paystack_fee_payer / payments.customer_fee_percent).
 *
 * When the customer pays the fee, the payer is charged the order total PLUS a service fee. For each payment:
 *   amount_pesewas              = what Paystack charges the payer = order total + service_fee_pesewas   (so verify, refunds and duplicates keep working unchanged)
 *   service_fee_pesewas         = the extra amount (0 when ChooLink pays the fee, and for every payment made before this migration)
 *   service_fee_bps             = the rate that was applied (195 = 1.95%), kept for audit
 *   transaction_charge_pesewas  = commission + recovery + service fee (all of it stays with ChooLink)
 *   vendor_share_pesewas        = amount - transaction_charge = order total - commission - recovery  (the vendor is paid exactly as before)
 * The ledger gets SERVICE_FEE (collected with a payment) and SERVICE_FEE_REVERSED (given back with a refund).
 */
export class PaymentServiceFee1810000000009 implements MigrationInterface {
  name = "PaymentServiceFee1810000000009";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE payments ADD COLUMN service_fee_pesewas int NOT NULL DEFAULT 0, ADD COLUMN service_fee_bps int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE payments DROP CONSTRAINT "CHK_payments_split"`);
    await q.query(`ALTER TABLE payments ADD CONSTRAINT "CHK_payments_split" CHECK (
      amount_pesewas > 0 AND service_fee_pesewas >= 0 AND service_fee_pesewas < amount_pesewas AND service_fee_bps >= 0 AND recovery_pesewas >= 0
      AND transaction_charge_pesewas = commission_pesewas + recovery_pesewas + service_fee_pesewas
      AND vendor_share_pesewas = amount_pesewas - transaction_charge_pesewas AND vendor_share_pesewas >= 0)`);
    await q.query(`ALTER TABLE ledger_entries DROP CONSTRAINT "CHK_ledger_type"`);
    await q.query(`ALTER TABLE ledger_entries ADD CONSTRAINT "CHK_ledger_type" CHECK (entry_type IN
      ('CUSTOMER_PAYMENT','PLATFORM_COMMISSION','RECOVERY_DEDUCTED','VENDOR_SHARE','PROVIDER_FEE','REFUND','COMMISSION_REVERSED','VENDOR_RECOVERY_DUE','VENDOR_RECOVERY_SETTLED',
       'SERVICE_FEE','SERVICE_FEE_REVERSED'))`);
  }

  /** Refuses to run once a service fee has been charged: the ledger is append-only, and dropping the column would lose how the money was split. */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM payments WHERE service_fee_pesewas > 0) OR EXISTS (SELECT 1 FROM ledger_entries WHERE entry_type IN ('SERVICE_FEE','SERVICE_FEE_REVERSED')) THEN
        RAISE EXCEPTION 'Cannot revert: service fees have already been charged and recorded in the ledger';
      END IF; END $$`);
    await q.query(`ALTER TABLE ledger_entries DROP CONSTRAINT "CHK_ledger_type"`);
    await q.query(`ALTER TABLE ledger_entries ADD CONSTRAINT "CHK_ledger_type" CHECK (entry_type IN
      ('CUSTOMER_PAYMENT','PLATFORM_COMMISSION','RECOVERY_DEDUCTED','VENDOR_SHARE','PROVIDER_FEE','REFUND','COMMISSION_REVERSED','VENDOR_RECOVERY_DUE','VENDOR_RECOVERY_SETTLED'))`);
    await q.query(`ALTER TABLE payments DROP CONSTRAINT "CHK_payments_split"`);
    await q.query(`ALTER TABLE payments ADD CONSTRAINT "CHK_payments_split" CHECK (amount_pesewas > 0 AND transaction_charge_pesewas = commission_pesewas + recovery_pesewas
      AND vendor_share_pesewas = amount_pesewas - transaction_charge_pesewas AND vendor_share_pesewas >= 0 AND recovery_pesewas >= 0)`);
    await q.query(`ALTER TABLE payments DROP COLUMN service_fee_bps, DROP COLUMN service_fee_pesewas`);
  }
}
