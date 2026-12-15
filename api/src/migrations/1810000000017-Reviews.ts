import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Customer reviews of completed orders. One review per order (the order is the proof that the customer really bought it).
 * vendors.rating_count / rating_sum count only VISIBLE reviews and are recomputed from the reviews table inside the same transaction
 * as every change, so they cannot drift. Hiding a review (moderation) keeps the row and who hid it, and removes it from the numbers.
 */
export class Reviews1810000000017 implements MigrationInterface {
  name = "Reviews1810000000017";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      customer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      reviewer_name varchar(60) NOT NULL,
      rating smallint NOT NULL,
      comment varchar(600),
      status varchar(8) NOT NULL DEFAULT 'VISIBLE',
      vendor_reply varchar(600),
      vendor_replied_at timestamptz,
      vendor_reply_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      hidden_reason varchar(300),
      hidden_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      hidden_at timestamptz,
      edited_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_reviews_rating" CHECK (rating BETWEEN 1 AND 5),
      CONSTRAINT "CHK_reviews_status" CHECK (status IN ('VISIBLE','HIDDEN'))
    )`);
    await q.query(`CREATE INDEX "IDX_reviews_vendor" ON reviews (vendor_id, status, created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_reviews_status" ON reviews (status, created_at DESC)`);
    await q.query(`CREATE TRIGGER "TRG_reviews_updated_at" BEFORE UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION set_updated_at()`);
    await q.query(`ALTER TABLE vendors ADD COLUMN rating_count integer NOT NULL DEFAULT 0, ADD COLUMN rating_sum integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE vendors ADD CONSTRAINT "CHK_vendors_rating" CHECK (rating_count >= 0 AND rating_sum >= 0 AND rating_sum <= rating_count * 5)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const r = (await q.query(`SELECT count(*)::int AS n FROM reviews`)) as { n: number }[];
    if (r[0].n > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error(`Refusing to drop ${r[0].n} customer reviews. Set ALLOW_DESTRUCTIVE_DOWN=1 if you really mean it.`);
    await q.query(`ALTER TABLE vendors DROP CONSTRAINT IF EXISTS "CHK_vendors_rating"`);
    await q.query(`ALTER TABLE vendors DROP COLUMN IF EXISTS rating_count, DROP COLUMN IF EXISTS rating_sum`);
    await q.query(`DROP TABLE IF EXISTS reviews`);
  }
}
