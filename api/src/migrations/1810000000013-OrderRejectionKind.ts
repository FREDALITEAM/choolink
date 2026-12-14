import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * A vendor that does not answer in time and a vendor that says no both end as REJECTED (same refund, same rules), but the people
 * looking at the order must see the difference: "Time up" is not "Rejected". orders.rejection_kind records which one it was.
 * Existing rejected orders are filled in from the reason that was stored with them.
 */
export class OrderRejectionKind1810000000013 implements MigrationInterface {
  name = "OrderRejectionKind1810000000013";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE orders ADD COLUMN rejection_kind varchar(8)`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_rejection_kind" CHECK (rejection_kind IS NULL OR rejection_kind IN ('VENDOR','TIMEOUT'))`);
    await q.query(`UPDATE orders SET rejection_kind = CASE WHEN rejection_reason = 'The vendor did not respond in time' THEN 'TIMEOUT' ELSE 'VENDOR' END WHERE status = 'REJECTED'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS "CHK_orders_rejection_kind"`);
    await q.query(`ALTER TABLE orders DROP COLUMN IF EXISTS rejection_kind`);
  }
}
