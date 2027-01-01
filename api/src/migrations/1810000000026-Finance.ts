import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Finance: ChooLink's own expenses (with approval by the super administrators) and approval of the settings that decide who approves.
 *
 *  - expenses: one row per expense or per REVERSAL (a correction is a new, approved row, never an edit). The money columns are immutable
 *    (a trigger refuses edits and deletes), and a decided row (APPROVED / REJECTED / EXPIRED / CANCELLED) can never change status again.
 *    Only APPROVED rows count towards the figures.
 *  - expense_votes: one vote per super administrator per expense; never changed or removed.
 *  - setting_change_requests: a change to a protected setting (the approval rules themselves) waits for a second super administrator.
 *  - permissions admin.finance.view and admin.expenses.record.
 */
export class Finance1810000000026 implements MigrationInterface {
  name = "Finance1810000000026";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE expenses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      created_by_user_id uuid NOT NULL REFERENCES users(id),
      kind varchar(10) NOT NULL DEFAULT 'EXPENSE',
      reverses_expense_id uuid REFERENCES expenses(id),
      amount_pesewas bigint NOT NULL,
      category varchar(30) NOT NULL,
      incurred_on date NOT NULL,
      description varchar(500) NOT NULL,
      supplier varchar(120),
      receipt_key varchar(300),
      status varchar(12) NOT NULL DEFAULT 'PENDING',
      expires_at timestamptz NOT NULL,
      reminded_at timestamptz,
      decided_at timestamptz,
      decision_note varchar(300),
      self_approved boolean NOT NULL DEFAULT false,
      idempotency_key varchar(80) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_expenses_kind" CHECK (kind IN ('EXPENSE','REVERSAL')),
      CONSTRAINT "CHK_expenses_status" CHECK (status IN ('PENDING','APPROVED','REJECTED','EXPIRED','CANCELLED')),
      CONSTRAINT "CHK_expenses_amount" CHECK (amount_pesewas > 0),
      CONSTRAINT "CHK_expenses_reversal" CHECK ((kind = 'REVERSAL') = (reverses_expense_id IS NOT NULL)),
      CONSTRAINT "CHK_expenses_category" CHECK (category IN ('HOSTING','MESSAGING','MARKETING','SALARIES','SOFTWARE','LEGAL','TAX','EQUIPMENT','OTHER'))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_expenses_idem" ON expenses (created_by_user_id, idempotency_key)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_expenses_one_reversal" ON expenses (reverses_expense_id) WHERE status IN ('PENDING','APPROVED')`);
    await q.query(`CREATE INDEX "IDX_expenses_pending" ON expenses (expires_at) WHERE status = 'PENDING'`);
    await q.query(`CREATE INDEX "IDX_expenses_approved" ON expenses (incurred_on) WHERE status = 'APPROVED'`);
    await q.query(`CREATE INDEX "IDX_expenses_created" ON expenses (created_at DESC)`);

    await q.query(`CREATE FUNCTION expenses_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'expenses cannot be deleted; record a reversal instead'; END IF;
        IF NEW.amount_pesewas <> OLD.amount_pesewas OR NEW.kind <> OLD.kind OR NEW.category <> OLD.category OR NEW.incurred_on <> OLD.incurred_on
           OR NEW.description <> OLD.description OR NEW.created_by_user_id <> OLD.created_by_user_id OR NEW.created_at <> OLD.created_at
           OR NEW.reverses_expense_id IS DISTINCT FROM OLD.reverses_expense_id OR NEW.receipt_key IS DISTINCT FROM OLD.receipt_key OR NEW.supplier IS DISTINCT FROM OLD.supplier
        THEN RAISE EXCEPTION 'the details of an expense cannot be edited; record a reversal and a new expense instead'; END IF;
        IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN RAISE EXCEPTION 'a decided expense cannot change status'; END IF;
        RETURN NEW;
      END $$`);
    await q.query(`CREATE TRIGGER expenses_guard_trg BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION expenses_guard()`);

    await q.query(`CREATE TABLE expense_votes (
      expense_id uuid NOT NULL REFERENCES expenses(id),
      user_id uuid NOT NULL REFERENCES users(id),
      decision varchar(8) NOT NULL,
      note varchar(300),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (expense_id, user_id),
      CONSTRAINT "CHK_expense_votes_decision" CHECK (decision IN ('APPROVE','REJECT'))
    )`);
    await q.query(`CREATE FUNCTION expense_votes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'votes cannot be changed or removed'; END $$`);
    await q.query(`CREATE TRIGGER expense_votes_guard_trg BEFORE UPDATE OR DELETE ON expense_votes FOR EACH ROW EXECUTE FUNCTION expense_votes_guard()`);

    await q.query(`CREATE TABLE setting_change_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      setting_key varchar(80) NOT NULL,
      old_value jsonb,
      new_value jsonb,
      requested_by_user_id uuid NOT NULL REFERENCES users(id),
      status varchar(10) NOT NULL DEFAULT 'PENDING',
      decided_by_user_id uuid REFERENCES users(id),
      decided_at timestamptz,
      note varchar(300),
      expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_setting_requests_status" CHECK (status IN ('PENDING','APPLIED','REJECTED','CANCELLED','EXPIRED'))
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_setting_requests_pending" ON setting_change_requests (setting_key) WHERE status = 'PENDING'`);

    await q.query(`INSERT INTO permissions (code, name, group_key, group_label, group_order, sort_order) VALUES
      ('admin.finance.view', 'See revenue, expenses and profit', 'finance', 'Finance', 10, COALESCE((SELECT max(sort_order) FROM permissions), 0) + 1),
      ('admin.expenses.record', 'Record ChooLink expenses (super administrators approve them)', 'finance', 'Finance', 10, COALESCE((SELECT max(sort_order) FROM permissions), 0) + 2)
      ON CONFLICT (code) DO NOTHING`);
    await q.query(`INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id FROM roles r, permissions p WHERE r.code IN ('SUPER_ADMIN','OPERATIONS_ADMIN','FINANCE') AND p.code IN ('admin.finance.view','admin.expenses.record')
      ON CONFLICT DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('admin.finance.view','admin.expenses.record'))`);
    await q.query(`DELETE FROM permissions WHERE code IN ('admin.finance.view','admin.expenses.record')`);
    await q.query(`DROP TABLE setting_change_requests`);
    await q.query(`DROP TABLE expense_votes`);
    await q.query(`DROP FUNCTION expense_votes_guard()`);
    await q.query(`DROP TABLE expenses`);
    await q.query(`DROP FUNCTION expenses_guard()`);
  }
}
