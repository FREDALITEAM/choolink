import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Favourites (a customer's saved meals and vendors) and share links (a short code for a vendor or a meal, with a daily click count).
 * Both are plain, non-money tables. A favourite row is exactly one of meal / vendor; a share link is exactly one of vendor / meal, once.
 */
export class FavouritesShare1810000000018 implements MigrationInterface {
  name = "FavouritesShare1810000000018";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE favourites (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      meal_id uuid REFERENCES meals(id) ON DELETE CASCADE,
      vendor_id uuid REFERENCES vendors(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_favourites_one_target" CHECK ((meal_id IS NULL) <> (vendor_id IS NULL))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_favourites_meal" ON favourites (user_id, meal_id) WHERE meal_id IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_favourites_vendor" ON favourites (user_id, vendor_id) WHERE vendor_id IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_favourites_user" ON favourites (user_id, created_at DESC)`);

    await q.query(`CREATE TABLE share_links (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code varchar(12) NOT NULL UNIQUE,
      kind varchar(8) NOT NULL,
      meal_id uuid REFERENCES meals(id) ON DELETE CASCADE,
      vendor_id uuid REFERENCES vendors(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_share_links_kind" CHECK ((kind = 'MEAL' AND meal_id IS NOT NULL AND vendor_id IS NULL) OR (kind = 'VENDOR' AND vendor_id IS NOT NULL AND meal_id IS NULL))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_share_links_meal" ON share_links (meal_id) WHERE meal_id IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_share_links_vendor" ON share_links (vendor_id) WHERE vendor_id IS NOT NULL`);
    await q.query(`CREATE TABLE share_link_clicks (
      link_id uuid NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
      day date NOT NULL,
      clicks integer NOT NULL DEFAULT 0,
      PRIMARY KEY (link_id, day),
      CONSTRAINT "CHK_share_clicks" CHECK (clicks >= 0)
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS share_link_clicks`);
    await q.query(`DROP TABLE IF EXISTS share_links`);
    await q.query(`DROP TABLE IF EXISTS favourites`);
  }
}
