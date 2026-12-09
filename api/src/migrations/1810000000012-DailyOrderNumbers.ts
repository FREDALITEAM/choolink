import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Vendor daily order numbers ("06"): a short number handed out per vendor per business day (Africa/Accra calendar day) when the vendor
 * ACCEPTS an order, so the food package can be labelled and the customer can say "number 6" at pickup. The long reference (CL-MV5VVX)
 * and the collection code are untouched.
 *
 *  - orders.daily_number / daily_date are set once, at acceptance, and never change. Orders created before this migration keep NULL
 *    until they are next handled by the vendor (prepare / ready / dispatch), when they are numbered on that day.
 *  - vendor_daily_order_counters holds the last number given out for (vendor, day). The number is taken with one atomic upsert, inside
 *    the order's own transaction: concurrent accepts for one vendor queue on that row (no duplicates), a rolled-back accept gives the number
 *    back (no gaps), and a new day starts a new row (so the sequence restarts at 1).
 *  - Unique index (vendor_id, daily_date, daily_number) is the database backstop.
 */
export class DailyOrderNumbers1810000000012 implements MigrationInterface {
  name = "DailyOrderNumbers1810000000012";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE orders ADD COLUMN daily_number int, ADD COLUMN daily_date date`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_daily_number" CHECK (
      (daily_number IS NULL AND daily_date IS NULL) OR (daily_number IS NOT NULL AND daily_number > 0 AND daily_date IS NOT NULL))`);
    await q.query(`CREATE UNIQUE INDEX "UQ_orders_vendor_daily_number" ON orders (vendor_id, daily_date, daily_number) WHERE daily_number IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_orders_vendor_daily_date" ON orders (vendor_id, daily_date) WHERE daily_number IS NOT NULL`);
    await q.query(`CREATE TABLE vendor_daily_order_counters (
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      day date NOT NULL,
      last_number int NOT NULL CHECK (last_number > 0),
      PRIMARY KEY (vendor_id, day)
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS vendor_daily_order_counters`);
    await q.query(`DROP INDEX IF EXISTS "IDX_orders_vendor_daily_date"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_orders_vendor_daily_number"`);
    await q.query(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS "CHK_orders_daily_number"`);
    await q.query(`ALTER TABLE orders DROP COLUMN IF EXISTS daily_number, DROP COLUMN IF EXISTS daily_date`);
  }
}
