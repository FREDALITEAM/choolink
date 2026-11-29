import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * 1. Pickup orders get a 2-digit collection code; delivery orders have no code (buyer and delivery guy reach each other by phone,
 *    and the order is marked delivered by the delivery guy's link, the vendor or the buyer). Old 6-digit codes stay valid as data.
 * 2. Commission settings are typed as people say them: commission.rate_percent (10 = 10%) and commission.min_ghs (1.50 = GH₵1.50).
 *    Stored values from the old keys are converted.
 */
export class SimplerHandoverAndPercentSettings1810000000001 implements MigrationInterface {
  name = "SimplerHandoverAndPercentSettings1810000000001";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE orders ALTER COLUMN handover_code DROP NOT NULL`);
    await q.query(`ALTER TABLE orders DROP CONSTRAINT "CHK_orders_handover_code"`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_handover_code" CHECK (handover_code IS NULL OR handover_code ~ '^[0-9]{2}$' OR handover_code ~ '^[0-9]{6}$')`);
    await q.query(`ALTER TABLE orders DROP CONSTRAINT "CHK_orders_handover_method"`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_handover_method" CHECK (handover_method IS NULL OR handover_method IN ('CODE','RIDER_LINK','VENDOR_CONFIRMED','CUSTOMER_CONFIRMED','ADMIN_OVERRIDE'))`);
    await q.query(`INSERT INTO platform_settings (key, value, updated_by_user_id, updated_at)
                   SELECT 'commission.rate_percent', to_jsonb(round((value #>> '{}')::numeric / 100, 2)), updated_by_user_id, now() FROM platform_settings WHERE key = 'commission.rate_bps'
                   ON CONFLICT (key) DO NOTHING`);
    await q.query(`INSERT INTO platform_settings (key, value, updated_by_user_id, updated_at)
                   SELECT 'commission.min_ghs', to_jsonb(round((value #>> '{}')::numeric / 100, 2)), updated_by_user_id, now() FROM platform_settings WHERE key = 'commission.min_pesewas'
                   ON CONFLICT (key) DO NOTHING`);
    await q.query(`DELETE FROM platform_settings WHERE key IN ('commission.rate_bps', 'commission.min_pesewas')`);
    // The old default (5 tries) was for 6-digit codes; a stored value above the new maximum would be rejected on the next save.
    await q.query(`UPDATE platform_settings SET value = to_jsonb(LEAST((value #>> '{}')::int, 5)) WHERE key = 'orders.handover_max_attempts'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO platform_settings (key, value, updated_by_user_id, updated_at)
                   SELECT 'commission.rate_bps', to_jsonb(round((value #>> '{}')::numeric * 100)::int), updated_by_user_id, now() FROM platform_settings WHERE key = 'commission.rate_percent'
                   ON CONFLICT (key) DO NOTHING`);
    await q.query(`INSERT INTO platform_settings (key, value, updated_by_user_id, updated_at)
                   SELECT 'commission.min_pesewas', to_jsonb(round((value #>> '{}')::numeric * 100)::int), updated_by_user_id, now() FROM platform_settings WHERE key = 'commission.min_ghs'
                   ON CONFLICT (key) DO NOTHING`);
    await q.query(`DELETE FROM platform_settings WHERE key IN ('commission.rate_percent', 'commission.min_ghs')`);
    await q.query(`UPDATE orders SET handover_code = lpad(handover_code, 6, '0') WHERE handover_code IS NOT NULL AND length(handover_code) = 2`);
    await q.query(`UPDATE orders SET handover_code = '000000' WHERE handover_code IS NULL`);
    await q.query(`UPDATE orders SET handover_method = 'CODE' WHERE handover_method IN ('VENDOR_CONFIRMED','CUSTOMER_CONFIRMED')`);
    await q.query(`ALTER TABLE orders DROP CONSTRAINT "CHK_orders_handover_method"`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_handover_method" CHECK (handover_method IS NULL OR handover_method IN ('CODE','RIDER_LINK','ADMIN_OVERRIDE'))`);
    await q.query(`ALTER TABLE orders DROP CONSTRAINT "CHK_orders_handover_code"`);
    await q.query(`ALTER TABLE orders ADD CONSTRAINT "CHK_orders_handover_code" CHECK (handover_code ~ '^[0-9]{6}$')`);
    await q.query(`ALTER TABLE orders ALTER COLUMN handover_code SET NOT NULL`);
  }
}
