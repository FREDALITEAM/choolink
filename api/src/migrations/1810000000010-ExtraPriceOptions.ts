import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Extras with up to 3 price options ("Chicken": Drumstick GH₵10, Breast GH₵15) and unique extra names per meal.
 *
 *  - meal_extra_options holds the prices. Every extra has at least one active option; the old meal_extras.price_pesewas becomes its
 *    first (and only) option, so every existing extra keeps its price. An extra with a single option works exactly as before.
 *    At most 3 ACTIVE options per extra (trigger, so no code path can exceed it). Options are archived, never deleted, because past orders point at them.
 *  - Within one extra, active option labels are unique (case-insensitive). A label is required by the API whenever an extra has more than one option.
 *  - order_item_extras remembers which option was chosen (option_id) and its label at order time (option_label). Old rows are linked to their only option.
 *  - Active extra names are unique per meal (case-insensitive). Existing duplicates are renamed first: the 2nd "Egg" becomes "Egg (2)", and so on.
 */
export class ExtraPriceOptions1810000000010 implements MigrationInterface {
  name = "ExtraPriceOptions1810000000010";

  public async up(q: QueryRunner): Promise<void> {
    // 1. Make extra names unique per meal (rename duplicates so the unique index can be created; nothing is deleted).
    await q.query(`WITH d AS (
        SELECT id, name, row_number() OVER (PARTITION BY meal_id, lower(btrim(name)) ORDER BY sort_order, created_at, id) AS rn
          FROM meal_extras WHERE NOT is_archived)
      UPDATE meal_extras e SET name = left(btrim(d.name), 52) || ' (' || d.rn || ')' FROM d WHERE e.id = d.id AND d.rn > 1`);
    // A renamed value can itself clash with an existing name ("Egg (2)" already there): fall back to a suffix made from the row id.
    await q.query(`WITH d AS (
        SELECT id, name, row_number() OVER (PARTITION BY meal_id, lower(btrim(name)) ORDER BY sort_order, created_at, id) AS rn
          FROM meal_extras WHERE NOT is_archived)
      UPDATE meal_extras e SET name = left(btrim(d.name), 50) || ' (' || substr(e.id::text, 1, 6) || ')' FROM d WHERE e.id = d.id AND d.rn > 1`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meal_extras_name" ON meal_extras (meal_id, lower(btrim(name))) WHERE NOT is_archived`);

    // 2. Price options.
    await q.query(`CREATE TABLE meal_extra_options (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      extra_id uuid NOT NULL REFERENCES meal_extras(id) ON DELETE CASCADE,
      label varchar(40),
      price_pesewas int NOT NULL,
      is_available boolean NOT NULL DEFAULT true,
      is_archived boolean NOT NULL DEFAULT false,
      sort_order int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_meal_extra_options_price" CHECK (price_pesewas >= 0 AND price_pesewas <= 1000000),
      CONSTRAINT "CHK_meal_extra_options_label" CHECK (label IS NULL OR btrim(label) <> '')
    )`);
    await q.query(`CREATE INDEX "IDX_meal_extra_options_extra" ON meal_extra_options (extra_id, sort_order) WHERE NOT is_archived`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meal_extra_options_label" ON meal_extra_options (extra_id, lower(btrim(label))) WHERE NOT is_archived AND label IS NOT NULL`);
    await q.query(`CREATE TRIGGER "TRG_meal_extra_options_updated_at" BEFORE UPDATE ON meal_extra_options FOR EACH ROW EXECUTE FUNCTION set_updated_at()`);
    await q.query(`CREATE OR REPLACE FUNCTION meal_extra_options_max3() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT NEW.is_archived AND (SELECT count(*) FROM meal_extra_options WHERE extra_id = NEW.extra_id AND NOT is_archived AND id <> NEW.id) >= 3 THEN
          RAISE EXCEPTION 'An extra can have at most 3 price options' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END $$`);
    await q.query(`CREATE TRIGGER "TRG_meal_extra_options_max3" BEFORE INSERT OR UPDATE ON meal_extra_options FOR EACH ROW EXECUTE FUNCTION meal_extra_options_max3()`);

    // 3. Every existing extra keeps its price as its one option.
    await q.query(`INSERT INTO meal_extra_options (extra_id, label, price_pesewas, is_available, is_archived, sort_order)
                   SELECT id, NULL, price_pesewas, true, is_archived, 0 FROM meal_extras`);

    // 4. Orders remember the option chosen.
    await q.query(`ALTER TABLE order_item_extras ADD COLUMN option_id uuid REFERENCES meal_extra_options(id) ON DELETE RESTRICT, ADD COLUMN option_label varchar(40)`);
    await q.query(`UPDATE order_item_extras oie SET option_id = o.id FROM meal_extra_options o WHERE o.extra_id = oie.extra_id`);
    await q.query(`CREATE INDEX "IDX_order_item_extras_option" ON order_item_extras (option_id)`);

    // 5. The price now lives on the options only.
    await q.query(`ALTER TABLE meal_extras DROP COLUMN price_pesewas`);
  }

  /** Goes back to one price per extra: each extra keeps the price of its first active option (the others are lost; orders keep their own snapshot). */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE meal_extras ADD COLUMN price_pesewas int NOT NULL DEFAULT 0`);
    await q.query(`UPDATE meal_extras e SET price_pesewas = COALESCE(
        (SELECT o.price_pesewas FROM meal_extra_options o WHERE o.extra_id = e.id ORDER BY o.is_archived, o.sort_order, o.created_at LIMIT 1), 0)`);
    await q.query(`ALTER TABLE meal_extras ALTER COLUMN price_pesewas DROP DEFAULT`);
    await q.query(`ALTER TABLE meal_extras ADD CONSTRAINT "CHK_meal_extras_price" CHECK (price_pesewas >= 0 AND price_pesewas <= 1000000)`);
    await q.query(`DROP INDEX "IDX_order_item_extras_option"`);
    await q.query(`ALTER TABLE order_item_extras DROP COLUMN option_label, DROP COLUMN option_id`);
    await q.query(`DROP TABLE meal_extra_options`);
    await q.query(`DROP FUNCTION meal_extra_options_max3()`);
    await q.query(`DROP INDEX "UQ_meal_extras_name"`);
  }
}
