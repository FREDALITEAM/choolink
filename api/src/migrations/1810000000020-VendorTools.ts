import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Vendor tools.
 *  - Stock per meal (optional: NULL = not tracked). Taken when an order is created and given back when an unpaid order ends;
 *    `auto_sold_out` remembers that the system (not the vendor) switched the meal off at 0, so a restock can switch it back on.
 *    `low_stock_alerted` stops the same low-stock alert being sent again until the meal is restocked.
 *  - Closures (holidays / breaks): whole days (Ghana time) when a store takes no new orders. `vendor_closed_until()` is the one definition
 *    shared by SQL lists; the TypeScript store state reads the same functions.
 */
export class VendorTools1810000000020 implements MigrationInterface {
  name = "VendorTools1810000000020";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE meals
      ADD COLUMN stock_quantity integer,
      ADD COLUMN auto_sold_out boolean NOT NULL DEFAULT false,
      ADD COLUMN low_stock_alerted boolean NOT NULL DEFAULT false,
      ADD CONSTRAINT "CHK_meals_stock" CHECK (stock_quantity IS NULL OR stock_quantity >= 0)`);
    await q.query(`ALTER TABLE order_items ADD COLUMN stock_reserved integer NOT NULL DEFAULT 0`);
    await q.query(`CREATE TABLE vendor_closures (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      starts_on date NOT NULL,
      ends_on date NOT NULL,
      reason varchar(120),
      created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_vendor_closures_dates" CHECK (ends_on >= starts_on)
    )`);
    await q.query(`CREATE INDEX "IDX_vendor_closures_vendor" ON vendor_closures (vendor_id, ends_on)`);
    // Ghana is UTC+0 all year, so "today" is the UTC date. The covering closure that ends last decides the return date.
    await q.query(`CREATE FUNCTION vendor_closed_until(p_vendor uuid) RETURNS text LANGUAGE sql STABLE AS $$
      SELECT max(ends_on)::text FROM vendor_closures WHERE vendor_id = p_vendor AND (now() AT TIME ZONE 'UTC')::date BETWEEN starts_on AND ends_on $$`);
    await q.query(`CREATE FUNCTION vendor_closed_reason(p_vendor uuid) RETURNS text LANGUAGE sql STABLE AS $$
      SELECT reason FROM vendor_closures WHERE vendor_id = p_vendor AND (now() AT TIME ZONE 'UTC')::date BETWEEN starts_on AND ends_on ORDER BY ends_on DESC, created_at DESC LIMIT 1 $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const n = Number((await q.query(`SELECT count(*)::int AS n FROM vendor_closures`))[0].n) + Number((await q.query(`SELECT count(*)::int AS n FROM meals WHERE stock_quantity IS NOT NULL`))[0].n);
    if (n > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error("closures or stock levels exist; set ALLOW_DESTRUCTIVE_DOWN=1 to drop them");
    await q.query(`DROP FUNCTION vendor_closed_reason(uuid)`);
    await q.query(`DROP FUNCTION vendor_closed_until(uuid)`);
    await q.query(`DROP TABLE vendor_closures`);
    await q.query(`ALTER TABLE order_items DROP COLUMN stock_reserved`);
    await q.query(`ALTER TABLE meals DROP CONSTRAINT "CHK_meals_stock", DROP COLUMN low_stock_alerted, DROP COLUMN auto_sold_out, DROP COLUMN stock_quantity`);
  }
}
