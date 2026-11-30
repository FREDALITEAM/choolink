import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * New-order SMS to vendors can be switched off; in-app and push alerts always stay on.
 *  - vendors.new_order_sms: the vendor's own choice (on by default).
 *  - vendors.new_order_sms_blocked_*: ChooLink administrators stopped new-order SMS for this vendor (with a reason), whatever the
 *    vendor chose. The platform setting notifications.vendor_new_order_sms switches it off for everyone.
 *  - orders.accept_reminded_at: the "still waiting" reminder pushed shortly before the acceptance window closes (sent once).
 */
export class VendorOrderSmsSettings1810000000007 implements MigrationInterface {
  name = "VendorOrderSmsSettings1810000000007";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE vendors
      ADD COLUMN new_order_sms boolean NOT NULL DEFAULT true,
      ADD COLUMN new_order_sms_blocked_at timestamptz,
      ADD COLUMN new_order_sms_blocked_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN new_order_sms_blocked_reason varchar(300)`);
    await q.query(`ALTER TABLE orders ADD COLUMN accept_reminded_at timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE orders DROP COLUMN accept_reminded_at`);
    await q.query(`ALTER TABLE vendors DROP COLUMN new_order_sms_blocked_reason, DROP COLUMN new_order_sms_blocked_by_user_id, DROP COLUMN new_order_sms_blocked_at, DROP COLUMN new_order_sms`);
  }
}
