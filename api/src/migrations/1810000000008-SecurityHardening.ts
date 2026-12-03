import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Fixes from the full-project security review.
 *  - refunds.send_started_at: written BEFORE a refund is sent to Paystack; a retry that finds it set checks Paystack first, so a refund
 *    is never sent twice.
 *  - users.email_verified_at + email_verifications: an e-mail address is proven by a link before it can be used to sign in or receive
 *    security notices. Existing accounts are treated as verified (they were created before this check existed).
 *  - user_otps (phone, created_at) index: daily caps on SMS codes per phone number, enforced in the database.
 *  - payments.payer_ip: one visitor may hold only one community request at a time while paying.
 *  - vendors.pending_payout_*: a verified store's NEW payout account waits for an administrator; payouts keep going to the old account.
 *  - vendor_staff_invites: a person becomes staff only after accepting an invitation (no adding people, no revealing names by phone).
 */
export class SecurityHardening1810000000008 implements MigrationInterface {
  name = "SecurityHardening1810000000008";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE refunds ADD COLUMN send_started_at timestamptz`);
    // Refunds Paystack already has an id for were sent; others in REQUESTED with attempts > 0 may have been: check before re-sending.
    await q.query(`UPDATE refunds SET send_started_at = COALESCE(updated_at, created_at) WHERE paystack_refund_id IS NOT NULL OR (status = 'REQUESTED' AND attempts > 0)`);

    await q.query(`ALTER TABLE users ADD COLUMN email_verified_at timestamptz`);
    await q.query(`UPDATE users SET email_verified_at = now() WHERE email IS NOT NULL AND status IN ('ACTIVE','DEACTIVATED')`);
    await q.query(`CREATE TABLE email_verifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        email varchar(254) NOT NULL,
        token_hash char(64) NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_email_verifications_token" UNIQUE (token_hash)
      )`);
    await q.query(`CREATE INDEX "IDX_email_verifications_user" ON email_verifications (user_id, created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_user_otps_phone_created" ON user_otps (phone, created_at DESC)`);

    await q.query(`ALTER TABLE payments ADD COLUMN payer_ip varchar(64)`);
    await q.query(`CREATE INDEX "IDX_payments_pending_ip" ON payments (payer_ip) WHERE status = 'PENDING' AND payer_ip IS NOT NULL`);

    await q.query(`ALTER TABLE vendors
      ADD COLUMN pending_payout_method varchar(20),
      ADD COLUMN pending_payout_bank_code varchar(30),
      ADD COLUMN pending_payout_bank_name varchar(100),
      ADD COLUMN pending_payout_account_enc text,
      ADD COLUMN pending_payout_account_last4 varchar(4),
      ADD COLUMN pending_payout_account_name varchar(120),
      ADD COLUMN pending_payout_requested_at timestamptz,
      ADD COLUMN pending_payout_requested_by uuid REFERENCES users(id) ON DELETE SET NULL`);

    await q.query(`CREATE TABLE vendor_staff_invites (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
        phone varchar(20) NOT NULL,
        invited_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        status varchar(10) NOT NULL DEFAULT 'PENDING',
        responded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        responded_at timestamptz,
        expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_vendor_staff_invites_status" CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED'))
      )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_vendor_staff_invites_pending" ON vendor_staff_invites (vendor_id, phone) WHERE status = 'PENDING'`);
    await q.query(`CREATE INDEX "IDX_vendor_staff_invites_phone" ON vendor_staff_invites (phone) WHERE status = 'PENDING'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE vendor_staff_invites`);
    await q.query(`ALTER TABLE vendors DROP COLUMN pending_payout_requested_by, DROP COLUMN pending_payout_requested_at, DROP COLUMN pending_payout_account_name,
      DROP COLUMN pending_payout_account_last4, DROP COLUMN pending_payout_account_enc, DROP COLUMN pending_payout_bank_name, DROP COLUMN pending_payout_bank_code,
      DROP COLUMN pending_payout_method`);
    await q.query(`DROP INDEX IF EXISTS "IDX_payments_pending_ip"`);
    await q.query(`ALTER TABLE payments DROP COLUMN payer_ip`);
    await q.query(`DROP INDEX IF EXISTS "IDX_user_otps_phone_created"`);
    await q.query(`DROP TABLE email_verifications`);
    await q.query(`ALTER TABLE users DROP COLUMN email_verified_at`);
    await q.query(`ALTER TABLE refunds DROP COLUMN send_started_at`);
  }
}
