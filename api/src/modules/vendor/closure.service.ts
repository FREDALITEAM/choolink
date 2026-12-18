import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { RequestMeta, VendorActor } from "@/lib/auth/actor";

/**
 * Closures: whole days (Ghana time = UTC) when a store takes no new orders (holiday, travel, repairs). Customers see the store as closed, with the
 * return day and the reason; orders already placed are unaffected. The covering closure beats everything, including a manual "open".
 */
const MAX_DAYS = 90, MAX_ROWS = 30;
const today = () => new Date().toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
interface Row { id: string; starts_on: string; ends_on: string; reason: string | null; created_at: Date }
const dto = (r: Row) => ({ id: r.id, startsOn: r.starts_on, endsOn: r.ends_on, reason: r.reason, days: days(r.starts_on, r.ends_on), isActiveNow: r.starts_on <= today() && today() <= r.ends_on, createdAt: r.created_at });

export const ClosureService = {
  /** Current and upcoming closures (past ones are not listed). */
  async list(actor: VendorActor) {
    const db = await getDataSource();
    const rows = rowsOf<Row>(await db.query(
      `SELECT id, starts_on::text, ends_on::text, reason, created_at FROM vendor_closures WHERE vendor_id = $1 AND ends_on >= (now() AT TIME ZONE 'UTC')::date ORDER BY starts_on`, [actor.vendor.vendorId]));
    return rows.map(dto);
  },

  async create(actor: VendorActor, input: { startsOn: string; endsOn: string; reason?: string | null }, meta: RequestMeta) {
    const bad = (field: string, message: string) => Errors.validation([{ field, message }], message);
    if (input.startsOn < today()) throw bad("startsOn", "A closure cannot start in the past");
    if (input.endsOn < input.startsOn) throw bad("endsOn", "endsOn must be the same day or later than startsOn");
    if (days(input.startsOn, input.endsOn) > MAX_DAYS) throw bad("endsOn", `A closure can be at most ${MAX_DAYS} days`);
    const db = await getDataSource();
    const vendorId = actor.vendor.vendorId;
    const row = await db.transaction(async (m) => {
      await m.query(`SELECT id FROM vendors WHERE id = $1 FOR UPDATE`, [vendorId]); // one closure change at a time per store
      const n = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM vendor_closures WHERE vendor_id = $1 AND ends_on >= (now() AT TIME ZONE 'UTC')::date`, [vendorId]))[0].n;
      if (n >= MAX_ROWS) throw Errors.invalidState(`You can have at most ${MAX_ROWS} current or upcoming closures. Remove some first.`);
      const clash = rowsOf<{ starts_on: string; ends_on: string }>(await m.query(
        `SELECT starts_on::text, ends_on::text FROM vendor_closures WHERE vendor_id = $1 AND starts_on <= $3::date AND ends_on >= $2::date LIMIT 1`, [vendorId, input.startsOn, input.endsOn]))[0];
      if (clash) throw Errors.invalidState(`You already have a closure from ${clash.starts_on} to ${clash.ends_on} that overlaps these days. Remove it first.`);
      const r = rowsOf<Row>(await m.query(
        `INSERT INTO vendor_closures (vendor_id, starts_on, ends_on, reason, created_by_user_id) VALUES ($1,$2,$3,$4,$5) RETURNING id, starts_on::text, ends_on::text, reason, created_at`,
        [vendorId, input.startsOn, input.endsOn, input.reason?.trim() || null, actor.userId]))[0];
      await writeAuditLog({ actorUserId: actor.userId, vendorId, category: AuditCategory.VENDOR, action: AuditAction.CLOSURE_ADDED, entityType: "vendor_closures", entityId: r.id,
        summary: `Closed ${input.startsOn} to ${input.endsOn}`, newValues: { startsOn: input.startsOn, endsOn: input.endsOn, reason: input.reason ?? null }, meta }, m);
      return r;
    });
    return dto(row);
  },

  async remove(actor: VendorActor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    const r = rowsOf<{ id: string; starts_on: string; ends_on: string }>(await db.query(
      `DELETE FROM vendor_closures WHERE id = $1 AND vendor_id = $2 RETURNING id, starts_on::text, ends_on::text`, [id, actor.vendor.vendorId]))[0];
    if (!r) throw Errors.notFound("Closure");
    await writeAuditLog({ actorUserId: actor.userId, vendorId: actor.vendor.vendorId, category: AuditCategory.VENDOR, action: AuditAction.CLOSURE_REMOVED, entityType: "vendor_closures", entityId: id,
      summary: `Reopened: removed closure ${r.starts_on} to ${r.ends_on}`, meta });
    return { removed: true };
  },
};
