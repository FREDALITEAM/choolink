import type { MigrationInterface, QueryRunner } from "typeorm";

/** Support cases: a customer reports a problem with an order; the vendor answers; an administrator decides (and may refund through the normal refund flow). */
export class Support1810000000021 implements MigrationInterface {
  name = "Support1810000000021";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE support_cases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code varchar(12) NOT NULL UNIQUE,
      order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      customer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      kind varchar(20) NOT NULL,
      description varchar(1000) NOT NULL,
      status varchar(10) NOT NULL DEFAULT 'OPEN',
      vendor_stance varchar(10),
      resolution varchar(15),
      resolution_note varchar(500),
      refund_id uuid REFERENCES refunds(id) ON DELETE SET NULL,
      refund_amount_pesewas integer,
      fault varchar(10),
      resolved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      resolved_at timestamptz,
      last_activity_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_support_kind" CHECK (kind IN ('WRONG_ITEM','MISSING_ITEM','QUALITY','LATE','NOT_DELIVERED','OVERCHARGED','OTHER')),
      CONSTRAINT "CHK_support_status" CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED')),
      CONSTRAINT "CHK_support_stance" CHECK (vendor_stance IS NULL OR vendor_stance IN ('ACCEPTS','DISPUTES')),
      CONSTRAINT "CHK_support_resolution" CHECK (resolution IS NULL OR resolution IN ('REFUND_FULL','REFUND_PARTIAL','NO_REFUND','WITHDRAWN')),
      CONSTRAINT "CHK_support_fault" CHECK (fault IS NULL OR fault IN ('VENDOR','PLATFORM')),
      CONSTRAINT "CHK_support_resolved" CHECK ((status = 'RESOLVED') = (resolution IS NOT NULL)),
      CONSTRAINT "CHK_support_refund_amount" CHECK (refund_amount_pesewas IS NULL OR refund_amount_pesewas > 0)
    )`);
    // At most one unresolved case per order: a second report is a message on the first.
    await q.query(`CREATE UNIQUE INDEX "UQ_support_one_open_per_order" ON support_cases (order_id) WHERE status <> 'RESOLVED'`);
    await q.query(`CREATE INDEX "IDX_support_customer" ON support_cases (customer_user_id, created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_support_vendor" ON support_cases (vendor_id, created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_support_status" ON support_cases (status, last_activity_at DESC)`);
    await q.query(`CREATE TABLE support_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id uuid NOT NULL REFERENCES support_cases(id) ON DELETE CASCADE,
      author_kind varchar(10) NOT NULL,
      author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      body varchar(1000) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_support_msg_author" CHECK (author_kind IN ('CUSTOMER','VENDOR','ADMIN','SYSTEM'))
    )`);
    await q.query(`CREATE INDEX "IDX_support_messages_case" ON support_messages (case_id, created_at)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const n = Number((await q.query(`SELECT count(*)::int AS n FROM support_cases`))[0].n);
    if (n > 0 && process.env.ALLOW_DESTRUCTIVE_DOWN !== "1") throw new Error("support cases exist; set ALLOW_DESTRUCTIVE_DOWN=1 to drop them");
    await q.query(`DROP TABLE support_messages`);
    await q.query(`DROP TABLE support_cases`);
  }
}
