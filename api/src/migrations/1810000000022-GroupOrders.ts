import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Group (office) orders: a host opens a group for one store, people join with a link and add their own meals, the host places ONE order.
 * Each order line remembers who it is for (`for_name`, `group_user_id`) so the store can hand out the food and the host can see who owes what.
 */
export class GroupOrders1810000000022 implements MigrationInterface {
  name = "GroupOrders1810000000022";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE group_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code varchar(10) NOT NULL UNIQUE,
      host_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      title varchar(60) NOT NULL,
      fulfilment varchar(10) NOT NULL,
      delivery_zone_id uuid REFERENCES delivery_zones(id) ON DELETE SET NULL,
      status varchar(10) NOT NULL DEFAULT 'OPEN',
      closes_at timestamptz NOT NULL,
      order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      placed_at timestamptz,
      closed_at timestamptz,
      CONSTRAINT "CHK_group_orders_status" CHECK (status IN ('OPEN','PLACED','CANCELLED','EXPIRED')),
      CONSTRAINT "CHK_group_orders_fulfilment" CHECK (fulfilment IN ('PICKUP','DELIVERY')),
      CONSTRAINT "CHK_group_orders_placed" CHECK ((status = 'PLACED') = (placed_at IS NOT NULL))
    )`);
    await q.query(`CREATE INDEX "IDX_group_orders_host" ON group_orders (host_user_id, created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_group_orders_open" ON group_orders (closes_at) WHERE status = 'OPEN'`);
    await q.query(`CREATE TABLE group_order_members (
      group_id uuid NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (group_id, user_id)
    )`);
    await q.query(`CREATE INDEX "IDX_group_members_user" ON group_order_members (user_id)`);
    await q.query(`CREATE TABLE group_order_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      group_id uuid NOT NULL,
      user_id uuid NOT NULL,
      meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
      quantity int NOT NULL,
      extras jsonb NOT NULL DEFAULT '[]'::jsonb,
      sort_order int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (group_id, user_id) REFERENCES group_order_members(group_id, user_id) ON DELETE CASCADE,
      CONSTRAINT "CHK_group_items_qty" CHECK (quantity BETWEEN 1 AND 50)
    )`);
    await q.query(`CREATE INDEX "IDX_group_items_group" ON group_order_items (group_id, user_id, sort_order)`);
    await q.query(`ALTER TABLE orders ADD COLUMN group_order_id uuid REFERENCES group_orders(id) ON DELETE SET NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_orders_group" ON orders (group_order_id) WHERE group_order_id IS NOT NULL`);
    await q.query(`ALTER TABLE order_items ADD COLUMN for_name varchar(60), ADD COLUMN group_user_id uuid REFERENCES users(id) ON DELETE SET NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const n = Number((await q.query(`SELECT count(*)::int AS n FROM group_orders`))[0].n);
    if (n > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error("group orders exist; set ALLOW_DESTRUCTIVE_DOWN=1 to drop them");
    await q.query(`ALTER TABLE order_items DROP COLUMN group_user_id, DROP COLUMN for_name`);
    await q.query(`DROP INDEX "UQ_orders_group"`);
    await q.query(`ALTER TABLE orders DROP COLUMN group_order_id`);
    await q.query(`DROP TABLE group_order_items`);
    await q.query(`DROP TABLE group_order_members`);
    await q.query(`DROP TABLE group_orders`);
  }
}
