import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * `live_meal_deals.ends_at` is what customers read as "Ends ...". It used to be the end of the whole deal period, which is wrong for a deal
 * with weekdays or daily hours ("Saturday only" showed "ends tomorrow"). It is now when the price STOPS for now: the end of today's hours,
 * or midnight (Ghana time) before the first day that is not a deal day, never later than the end of the deal. The deal's own end date is
 * still enforced from the `meal_deals` row; this only changes what is shown.
 */
const VIEW = (endExpr: string) => `CREATE OR REPLACE VIEW live_meal_deals AS
  SELECT DISTINCT ON (d.meal_id) d.id, d.meal_id, d.vendor_id, d.deal_price_pesewas, m.price_pesewas AS regular_pesewas, ${endExpr} AS ends_at, d.max_portions, d.portions_used,
         CASE WHEN d.max_portions IS NULL THEN NULL ELSE d.max_portions - d.portions_used END AS remaining
    FROM meal_deals d JOIN meals m ON m.id = d.meal_id
    LEFT JOIN LATERAL (
      SELECT min(k) AS k FROM generate_series(1, 7) k
       WHERE (d.days_mask & (1 << (extract(isodow FROM ((now() AT TIME ZONE 'Africa/Accra') + k * interval '1 day'))::int - 1))) = 0
    ) nx ON true
   WHERE d.status = 'ACTIVE' AND NOT m.is_archived
     AND d.starts_at <= now() AND d.ends_at > now()
     AND d.deal_price_pesewas < m.price_pesewas
     AND (d.max_portions IS NULL OR d.portions_used < d.max_portions)
     AND (d.days_mask & (1 << (extract(isodow FROM (now() AT TIME ZONE 'Africa/Accra'))::int - 1))) <> 0
     AND (d.daily_from IS NULL OR ((now() AT TIME ZONE 'Africa/Accra')::time >= d.daily_from AND (now() AT TIME ZONE 'Africa/Accra')::time < d.daily_to))
     AND COALESCE((SELECT value::text FROM platform_settings WHERE key = 'deals.enabled'), 'true') <> 'false'
   ORDER BY d.meal_id, d.deal_price_pesewas, d.id`;

export class DealWindowEnd1810000000024 implements MigrationInterface {
  name = "DealWindowEnd1810000000024";
  public async up(q: QueryRunner): Promise<void> {
    await q.query(VIEW(`LEAST(d.ends_at,
      CASE WHEN d.daily_to IS NOT NULL THEN (date_trunc('day', now() AT TIME ZONE 'Africa/Accra') + d.daily_to) AT TIME ZONE 'Africa/Accra'
           WHEN nx.k IS NOT NULL THEN (date_trunc('day', now() AT TIME ZONE 'Africa/Accra') + nx.k * interval '1 day') AT TIME ZONE 'Africa/Accra' END)`));
  }
  public async down(q: QueryRunner): Promise<void> { await q.query(VIEW("d.ends_at")); }
}
