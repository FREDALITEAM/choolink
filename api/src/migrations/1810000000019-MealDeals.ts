import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Vendor deals: a temporary lower price on a meal ("slow day" deal). The vendor bears the whole discount; ChooLink never pays any of it.
 * An order simply records the lower price it was sold at (plus the regular price, for "was"), so commission, payouts, refunds and the
 * ledger need no special case. `live_meal_deals` is the single definition of "this deal is on right now" (status, dates, weekdays, hours in
 * Ghana time, portions left, still cheaper than the meal's price, and the admin switch `deals.enabled`), used by pricing and by every list.
 */
export class MealDeals1810000000019 implements MigrationInterface {
  name = "MealDeals1810000000019";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE meal_deals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
      group_id uuid NOT NULL,
      deal_price_pesewas integer NOT NULL,
      regular_price_pesewas integer NOT NULL,
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL,
      days_mask smallint NOT NULL DEFAULT 127,
      daily_from time,
      daily_to time,
      max_portions integer,
      portions_used integer NOT NULL DEFAULT 0,
      status varchar(10) NOT NULL DEFAULT 'ACTIVE',
      stopped_at timestamptz,
      created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_meal_deals_price" CHECK (deal_price_pesewas > 0 AND deal_price_pesewas < regular_price_pesewas),
      CONSTRAINT "CHK_meal_deals_dates" CHECK (ends_at > starts_at),
      CONSTRAINT "CHK_meal_deals_days" CHECK (days_mask BETWEEN 1 AND 127),
      CONSTRAINT "CHK_meal_deals_hours" CHECK ((daily_from IS NULL AND daily_to IS NULL) OR (daily_from IS NOT NULL AND daily_to IS NOT NULL AND daily_from < daily_to)),
      CONSTRAINT "CHK_meal_deals_portions" CHECK (portions_used >= 0 AND (max_portions IS NULL OR (max_portions > 0 AND portions_used <= max_portions))),
      CONSTRAINT "CHK_meal_deals_status" CHECK (status IN ('ACTIVE','STOPPED'))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meal_deals_one_active" ON meal_deals (meal_id) WHERE status = 'ACTIVE'`);
    await q.query(`CREATE INDEX "IDX_meal_deals_vendor" ON meal_deals (vendor_id, created_at DESC)`);
    await q.query(`CREATE VIEW live_meal_deals AS
      SELECT d.id, d.meal_id, d.vendor_id, d.deal_price_pesewas, m.price_pesewas AS regular_pesewas, d.ends_at, d.max_portions, d.portions_used,
             CASE WHEN d.max_portions IS NULL THEN NULL ELSE d.max_portions - d.portions_used END AS remaining
        FROM meal_deals d JOIN meals m ON m.id = d.meal_id
       WHERE d.status = 'ACTIVE' AND NOT m.is_archived
         AND d.starts_at <= now() AND d.ends_at > now()
         AND d.deal_price_pesewas < m.price_pesewas
         AND (d.max_portions IS NULL OR d.portions_used < d.max_portions)
         AND (d.days_mask & (1 << (extract(isodow FROM (now() AT TIME ZONE 'Africa/Accra'))::int - 1))) <> 0
         AND (d.daily_from IS NULL OR ((now() AT TIME ZONE 'Africa/Accra')::time >= d.daily_from AND (now() AT TIME ZONE 'Africa/Accra')::time < d.daily_to))
         AND COALESCE((SELECT value::text FROM platform_settings WHERE key = 'deals.enabled'), 'true') <> 'false'`);
    await q.query(`ALTER TABLE order_items
      ADD COLUMN deal_id uuid REFERENCES meal_deals(id) ON DELETE SET NULL,
      ADD COLUMN regular_unit_pesewas integer,
      ADD COLUMN deal_portions integer NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const n = Number((await q.query(`SELECT count(*)::int AS n FROM meal_deals`))[0].n);
    if (n > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error("meal_deals has rows; set ALLOW_DESTRUCTIVE_DOWN=1 to drop them");
    await q.query(`ALTER TABLE order_items DROP COLUMN deal_portions, DROP COLUMN regular_unit_pesewas, DROP COLUMN deal_id`);
    await q.query(`DROP VIEW live_meal_deals`);
    await q.query(`DROP TABLE meal_deals`);
  }
}
