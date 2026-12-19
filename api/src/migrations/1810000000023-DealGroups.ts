import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Deals v2. A deal is now a named container (`deal_groups`) that holds one row per meal (`meal_deals`, as before).
 *  - the container keeps how the deal was defined (percent off or a fixed price, "all meals"), so "Run again" can copy it;
 *  - the one-active-deal-per-meal index is replaced by an overlap check in the service (under the meal locks): two deals on one meal are fine
 *    when they can never be on at the same moment (dates, weekdays, hours). Discounts never add up: if two ever did apply, `live_meal_deals`
 *    returns only the lowest price for the meal (one row per meal), as a safety net.
 * Deals made before this migration become containers named "Deal on N meals" (or "<Meal> deal").
 */
export class DealGroups1810000000023 implements MigrationInterface {
  name = "DealGroups1810000000023";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE deal_groups (
      id uuid PRIMARY KEY,
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      name varchar(60) NOT NULL,
      percent_off smallint,
      fixed_price_pesewas integer,
      all_meals boolean NOT NULL DEFAULT false,
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL,
      days_mask smallint NOT NULL DEFAULT 127,
      daily_from time,
      daily_to time,
      max_portions integer,
      rerun_of uuid REFERENCES deal_groups(id) ON DELETE SET NULL,
      created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_deal_groups_dates" CHECK (ends_at > starts_at),
      CONSTRAINT "CHK_deal_groups_days" CHECK (days_mask BETWEEN 1 AND 127),
      CONSTRAINT "CHK_deal_groups_hours" CHECK ((daily_from IS NULL AND daily_to IS NULL) OR (daily_from IS NOT NULL AND daily_to IS NOT NULL AND daily_from < daily_to)),
      CONSTRAINT "CHK_deal_groups_cap" CHECK (max_portions IS NULL OR max_portions > 0),
      CONSTRAINT "CHK_deal_groups_how" CHECK (NOT (percent_off IS NOT NULL AND fixed_price_pesewas IS NOT NULL)),
      CONSTRAINT "CHK_deal_groups_percent" CHECK (percent_off IS NULL OR percent_off BETWEEN 1 AND 99),
      CONSTRAINT "CHK_deal_groups_fixed" CHECK (fixed_price_pesewas IS NULL OR fixed_price_pesewas > 0)
    )`);
    await q.query(`INSERT INTO deal_groups (id, vendor_id, name, percent_off, fixed_price_pesewas, starts_at, ends_at, days_mask, daily_from, daily_to, max_portions, created_by_user_id, created_at)
      SELECT d.group_id, (array_agg(d.vendor_id))[1],
             CASE WHEN count(*) = 1 THEN left((array_agg(m.name))[1], 54) || ' deal' ELSE 'Deal on ' || count(*) || ' meals' END,
             CASE WHEN count(*) > 1 THEN LEAST(99, GREATEST(1, (array_agg(round((d.regular_price_pesewas - d.deal_price_pesewas) * 100.0 / d.regular_price_pesewas)::int ORDER BY d.id))[1])) END,
             CASE WHEN count(*) = 1 THEN (array_agg(d.deal_price_pesewas))[1] END,
             min(d.starts_at), max(d.ends_at), (array_agg(d.days_mask ORDER BY d.id))[1], (array_agg(d.daily_from ORDER BY d.id))[1], (array_agg(d.daily_to ORDER BY d.id))[1], (array_agg(d.max_portions ORDER BY d.id))[1],
             (array_agg(d.created_by_user_id))[1], min(d.created_at)
        FROM meal_deals d JOIN meals m ON m.id = d.meal_id GROUP BY d.group_id`);
    await q.query(`ALTER TABLE meal_deals ADD CONSTRAINT "FK_meal_deals_group" FOREIGN KEY (group_id) REFERENCES deal_groups(id) ON DELETE CASCADE`);
    await q.query(`CREATE INDEX "IDX_meal_deals_group" ON meal_deals (group_id)`);
    await q.query(`CREATE INDEX "IDX_deal_groups_vendor" ON deal_groups (vendor_id, created_at DESC)`);
    await q.query(`DROP INDEX "UQ_meal_deals_one_active"`);
    await q.query(`CREATE INDEX "IDX_meal_deals_meal_active" ON meal_deals (meal_id) WHERE status = 'ACTIVE'`);
    // Same columns as before, but at most ONE row per meal (the lowest price), so a join can never double a meal.
    await q.query(`CREATE OR REPLACE VIEW live_meal_deals AS
      SELECT DISTINCT ON (d.meal_id) d.id, d.meal_id, d.vendor_id, d.deal_price_pesewas, m.price_pesewas AS regular_pesewas, d.ends_at, d.max_portions, d.portions_used,
             CASE WHEN d.max_portions IS NULL THEN NULL ELSE d.max_portions - d.portions_used END AS remaining
        FROM meal_deals d JOIN meals m ON m.id = d.meal_id
       WHERE d.status = 'ACTIVE' AND NOT m.is_archived
         AND d.starts_at <= now() AND d.ends_at > now()
         AND d.deal_price_pesewas < m.price_pesewas
         AND (d.max_portions IS NULL OR d.portions_used < d.max_portions)
         AND (d.days_mask & (1 << (extract(isodow FROM (now() AT TIME ZONE 'Africa/Accra'))::int - 1))) <> 0
         AND (d.daily_from IS NULL OR ((now() AT TIME ZONE 'Africa/Accra')::time >= d.daily_from AND (now() AT TIME ZONE 'Africa/Accra')::time < d.daily_to))
         AND COALESCE((SELECT value::text FROM platform_settings WHERE key = 'deals.enabled'), 'true') <> 'false'
       ORDER BY d.meal_id, d.deal_price_pesewas, d.id`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const dup = Number((await q.query(`SELECT count(*)::int AS n FROM (SELECT meal_id FROM meal_deals WHERE status = 'ACTIVE' GROUP BY meal_id HAVING count(*) > 1) x`))[0].n);
    if (dup > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error("some meals have several active deals; set ALLOW_DESTRUCTIVE_DOWN=1 to stop the extra ones and continue");
    if (dup > 0) await q.query(`UPDATE meal_deals SET status = 'STOPPED', stopped_at = now() WHERE status = 'ACTIVE' AND id NOT IN (SELECT DISTINCT ON (meal_id) id FROM meal_deals WHERE status = 'ACTIVE' ORDER BY meal_id, deal_price_pesewas, id)`);
    await q.query(`CREATE OR REPLACE VIEW live_meal_deals AS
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
    await q.query(`DROP INDEX "IDX_meal_deals_meal_active"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meal_deals_one_active" ON meal_deals (meal_id) WHERE status = 'ACTIVE'`);
    await q.query(`ALTER TABLE meal_deals DROP CONSTRAINT "FK_meal_deals_group"`);
    await q.query(`DROP INDEX "IDX_meal_deals_group"`);
    await q.query(`DROP TABLE deal_groups`);
  }
}
