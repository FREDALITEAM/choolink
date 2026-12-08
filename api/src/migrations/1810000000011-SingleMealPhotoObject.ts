import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * One stored object per meal photo (it used to be two: a 1200px "full" and a 480px "card", which showed up as every upload being
 * duplicated in Cloudflare R2).
 *
 *  - meal_images.content_hash (sha256 of the uploaded bytes) makes uploads idempotent: sending the same photo to the same meal twice
 *    (double click, retry, flaky network) can no longer create a second copy. Unique per meal.
 *  - Existing photos are collapsed: card_key now points at the full image, and the old small copy is queued for erasure in
 *    storage_delete_queue (the normal retrying purge removes it from R2). A small copy that an old order still shows is kept.
 *    Nothing is deleted by this migration itself, and the app keeps working if it is reverted.
 */
export class SingleMealPhotoObject1810000000011 implements MigrationInterface {
  name = "SingleMealPhotoObject1810000000011";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE meal_images ADD COLUMN content_hash char(64)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meal_images_hash" ON meal_images (meal_id, content_hash) WHERE content_hash IS NOT NULL`);

    await q.query(`INSERT INTO storage_delete_queue (storage_key, reason)
      SELECT DISTINCT i.card_key, 'meal_photo_collapsed' FROM meal_images i
       WHERE i.card_key <> i.full_key
         AND NOT EXISTS (SELECT 1 FROM order_items o WHERE o.image_key = i.card_key)
         AND NOT EXISTS (SELECT 1 FROM meal_images x WHERE x.id <> i.id AND (x.full_key = i.card_key OR x.card_key = i.card_key))
      ON CONFLICT (storage_key) DO NOTHING`);
    await q.query(`UPDATE meal_images i SET card_key = i.full_key
       WHERE i.card_key <> i.full_key
         AND NOT EXISTS (SELECT 1 FROM order_items o WHERE o.image_key = i.card_key)
         AND NOT EXISTS (SELECT 1 FROM meal_images x WHERE x.id <> i.id AND (x.full_key = i.card_key OR x.card_key = i.card_key))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "UQ_meal_images_hash"`);
    await q.query(`ALTER TABLE meal_images DROP COLUMN IF EXISTS content_hash`);
  }
}
