import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * The audit log (who did what) must not be editable. The ledger already refuses UPDATE and DELETE; this gives audit_logs the same
 * protection, and stops TRUNCATE on both tables.
 *
 * One change stays allowed on audit rows: the database itself clearing actor_user_id / vendor_id (FK ON DELETE SET NULL) when that
 * user or vendor is deleted. Nothing else in the row may change, and the link can only be cleared, never pointed somewhere else.
 */
export class AuditLogAppendOnly1810000000016 implements MigrationInterface {
  name = "AuditLogAppendOnly1810000000016";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'UPDATE'
           AND (to_jsonb(NEW) - 'actor_user_id' - 'vendor_id') = (to_jsonb(OLD) - 'actor_user_id' - 'vendor_id')
           AND (NEW.actor_user_id IS NULL OR NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id)
           AND (NEW.vendor_id IS NULL OR NEW.vendor_id IS NOT DISTINCT FROM OLD.vendor_id)
        THEN RETURN NEW; END IF;
        RAISE EXCEPTION 'audit_logs is append-only';
      END $$`);
    await q.query(`CREATE TRIGGER "TRG_audit_logs_append_only" BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only()`);
    await q.query(`CREATE OR REPLACE FUNCTION no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION '% cannot be truncated', TG_TABLE_NAME; END $$`);
    await q.query(`CREATE TRIGGER "TRG_audit_logs_no_truncate" BEFORE TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION no_truncate()`);
    await q.query(`CREATE TRIGGER "TRG_ledger_no_truncate" BEFORE TRUNCATE ON ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION no_truncate()`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TRIGGER IF EXISTS "TRG_ledger_no_truncate" ON ledger_entries`);
    await q.query(`DROP TRIGGER IF EXISTS "TRG_audit_logs_no_truncate" ON audit_logs`);
    await q.query(`DROP TRIGGER IF EXISTS "TRG_audit_logs_append_only" ON audit_logs`);
    await q.query(`DROP FUNCTION IF EXISTS no_truncate()`);
    await q.query(`DROP FUNCTION IF EXISTS audit_logs_append_only()`);
  }
}
