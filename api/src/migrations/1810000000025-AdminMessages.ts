import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Messages from administrators to people (email, SMS, push).
 *
 *  - message_campaigns: one row per send: who it went to (as chosen), the content, the status. Content is stored exactly as sent.
 *  - message_deliveries: one row per person per channel. This IS the work queue (a worker claims PENDING rows with FOR UPDATE SKIP LOCKED)
 *    and the report ("who got it, who did not, why") in one table. Unique per (campaign, channel, person) and per (campaign, channel, address),
 *    so a retried or replayed insert can never queue anybody twice.
 *  - users.marketing_opt_out_at: a person who does not want promotional messages (service messages ignore it).
 *  - permission admin.messages.send, given to the super and operations administrator roles.
 */
export class AdminMessages1810000000025 implements MigrationInterface {
  name = "AdminMessages1810000000025";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE users ADD COLUMN marketing_opt_out_at timestamptz`);

    await q.query(`CREATE TABLE message_campaigns (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      created_by_user_id uuid NOT NULL REFERENCES users(id),
      idempotency_key varchar(80) NOT NULL,
      kind varchar(12) NOT NULL,
      status varchar(12) NOT NULL DEFAULT 'SENDING',
      channels text[] NOT NULL,
      audience jsonb NOT NULL,
      content jsonb NOT NULL,
      content_hash char(64) NOT NULL,
      recipient_count integer NOT NULL DEFAULT 0,
      skipped jsonb NOT NULL DEFAULT '{}'::jsonb,
      cancelled_at timestamptz,
      cancelled_by_user_id uuid REFERENCES users(id),
      cancel_reason varchar(300),
      finished_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_message_campaigns_kind" CHECK (kind IN ('SERVICE','PROMOTIONAL')),
      CONSTRAINT "CHK_message_campaigns_status" CHECK (status IN ('SENDING','COMPLETED','CANCELLED')),
      CONSTRAINT "CHK_message_campaigns_channels" CHECK (cardinality(channels) BETWEEN 1 AND 3 AND channels <@ ARRAY['EMAIL','SMS','PUSH']::text[])
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_message_campaigns_idem" ON message_campaigns (created_by_user_id, idempotency_key)`);
    await q.query(`CREATE INDEX "IDX_message_campaigns_sending" ON message_campaigns (created_at) WHERE status = 'SENDING'`);
    await q.query(`CREATE INDEX "IDX_message_campaigns_created" ON message_campaigns (created_at DESC)`);
    await q.query(`CREATE INDEX "IDX_message_campaigns_dupe" ON message_campaigns (created_by_user_id, content_hash, created_at DESC)`);

    await q.query(`CREATE TABLE message_deliveries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id uuid NOT NULL REFERENCES message_campaigns(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id),
      channel varchar(5) NOT NULL,
      address varchar(254),
      group_type varchar(8) NOT NULL,
      vendor_id uuid,
      status varchar(10) NOT NULL DEFAULT 'PENDING',
      error_kind varchar(10),
      last_error varchar(300),
      attempt_count smallint NOT NULL DEFAULT 0,
      max_attempts smallint NOT NULL DEFAULT 5,
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
      processing_started_at timestamptz,
      sent_at timestamptz,
      provider_ref varchar(100),
      units smallint,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_message_deliveries_channel" CHECK (channel IN ('EMAIL','SMS','PUSH')),
      CONSTRAINT "CHK_message_deliveries_group" CHECK (group_type IN ('ADMIN','VENDOR','CUSTOMER')),
      CONSTRAINT "CHK_message_deliveries_status" CHECK (status IN ('PENDING','SENDING','SENT','FAILED','SKIPPED','CANCELLED')),
      CONSTRAINT "CHK_message_deliveries_error_kind" CHECK (error_kind IS NULL OR error_kind IN ('TRANSIENT','PERMANENT','UNKNOWN')),
      CONSTRAINT "CHK_message_deliveries_address" CHECK ((channel = 'PUSH') = (address IS NULL))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_message_deliveries_person" ON message_deliveries (campaign_id, channel, user_id)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_message_deliveries_address" ON message_deliveries (campaign_id, channel, address) WHERE address IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_message_deliveries_due" ON message_deliveries (channel, next_attempt_at, id) WHERE status = 'PENDING'`);
    await q.query(`CREATE INDEX "IDX_message_deliveries_stuck" ON message_deliveries (processing_started_at) WHERE status = 'SENDING'`);
    await q.query(`CREATE INDEX "IDX_message_deliveries_campaign" ON message_deliveries (campaign_id, channel, status)`);
    await q.query(`CREATE INDEX "IDX_message_deliveries_created" ON message_deliveries (created_at)`);

    // In-app/push notifications created by a campaign: lets the report count device pushes per campaign and a cancel stop the unsent ones.
    await q.query(`CREATE INDEX "IDX_notifications_admin_message" ON notifications ((data->>'campaignId')) WHERE type = 'ADMIN_MESSAGE'`);

    await q.query(`INSERT INTO permissions (code, name, group_key, group_label, group_order, sort_order)
      VALUES ('admin.messages.send', 'Send messages to administrators, vendors and customers (email, SMS, push)', 'messages', 'Messages', 9,
              COALESCE((SELECT max(sort_order) FROM permissions), 0) + 1)
      ON CONFLICT (code) DO NOTHING`);
    await q.query(`INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id FROM roles r, permissions p WHERE r.code IN ('SUPER_ADMIN','OPERATIONS_ADMIN') AND p.code = 'admin.messages.send'
      ON CONFLICT DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'admin.messages.send')`);
    await q.query(`DELETE FROM permissions WHERE code = 'admin.messages.send'`);
    await q.query(`DROP INDEX IF EXISTS "IDX_notifications_admin_message"`);
    await q.query(`DROP TABLE message_deliveries`);
    await q.query(`DROP TABLE message_campaigns`);
    await q.query(`ALTER TABLE users DROP COLUMN marketing_opt_out_at`);
  }
}
