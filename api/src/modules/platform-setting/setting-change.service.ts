import { getDataSource } from "@/database/data-source";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { activeSuperAdmins, isSuperAdmin } from "@/lib/auth/superAdmins";
import { EmailService } from "@/lib/email/email.service";
import { notify, dispatchAfterCommit } from "@/lib/notifications/notify";
import { env } from "@/config/env";
import { PlatformSettingService, SETTINGS, isProtectedSetting, validateSetting, type SettingKey } from "./platform-setting.service";

interface RequestRow { id: string; setting_key: string; old_value: unknown; new_value: unknown; requested_by_user_id: string; status: string; expires_at: Date; created_at: Date; decided_at: Date | null; note: string | null; requester: string; decider: string | null }

const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "string" ? v : JSON.stringify(v)).slice(0, 80);
const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const dto = (r: RequestRow) => ({
  id: r.id, key: r.setting_key, from: r.old_value, to: r.new_value, status: r.status, requestedBy: { id: r.requested_by_user_id, name: r.requester },
  decidedBy: r.decider, decidedAt: r.decided_at, note: r.note, expiresAt: r.expires_at, createdAt: r.created_at,
});

/**
 * Changes to the settings that decide who approves money. A second super administrator must approve (the person asking cannot), so nobody
 * can lower the bar and then pass their own expense. When there is only one super administrator nobody else exists, so it applies at once.
 */
export const SettingChangeService = {
  async submit(actor: Actor, key: string, raw: unknown, meta: RequestMeta) {
    if (!isProtectedSetting(key)) return { ...(await PlatformSettingService.update(actor, key, raw, meta)), pending: false };
    if (!(key in SETTINGS)) throw Errors.notFound("Setting");
    if (!isSuperAdmin(actor)) throw Errors.forbidden("Only a super administrator can change this setting.");
    const value = validateSetting(key as SettingKey, raw);
    const before = await PlatformSettingService.value(key as SettingKey);
    if (eq(before, value)) return { key, value, pending: false, unchanged: true };
    const others = (await activeSuperAdmins()).filter((x) => x.id !== actor.userId);
    if (!others.length) return { ...(await PlatformSettingService.update(actor, key, value, meta, { label: "no other super administrator exists to approve it" })), pending: false };

    const db = await getDataSource();
    const id = await db.transaction(async (m) => {
      await m.query(`UPDATE setting_change_requests SET status = 'EXPIRED' WHERE setting_key = $1 AND status = 'PENDING' AND expires_at <= now()`, [key]);
      const existing = rowsOf(await m.query(`SELECT 1 FROM setting_change_requests WHERE setting_key = $1 AND status = 'PENDING'`, [key]));
      if (existing.length) throw appError(ErrorCodes.INVALID_STATE, "A change to this setting is already waiting for approval. Decide or cancel it first.", 409, "change_pending");
      const row = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO setting_change_requests (setting_key, old_value, new_value, requested_by_user_id) VALUES ($1, $2::jsonb, $3::jsonb, $4) RETURNING id`,
        [key, JSON.stringify(before), JSON.stringify(value), actor.userId]))[0];
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.SETTING_CHANGE_REQUESTED, entityType: "setting_change_requests", entityId: row.id,
        summary: `Asked to change ${key} from ${show(before)} to ${show(value)}`, oldValues: { [key]: before }, newValues: { [key]: value }, meta }, m);
      await notify(m, { type: "ADMIN_ALERT", userIds: others.map((o) => o.id), title: `Approval needed: change ${key}`.slice(0, 120), url: "/admin/settings",
        body: `${actor.firstName} ${actor.lastName} wants to change ${key} from ${show(before)} to ${show(value)}. A second super administrator must approve it.`.slice(0, 500),
        data: { kind: "setting_change_request", requestId: row.id, key }, dedupeKey: `setting-request:${row.id}`, push: { urgency: "normal" } });
      return row.id;
    });
    dispatchAfterCommit();
    for (const o of others) await EmailService.sendNotice(o.email, { subject: `${env.appName}: approval needed to change ${key}`, title: "A setting change needs your approval",
      intro: `${actor.firstName} ${actor.lastName} wants to change ${key} from ${show(before)} to ${show(value)}. This setting decides who approves money, so a second super administrator has to agree. If you did not expect this, reject it.`,
      actionLabel: "Review", actionUrl: `${env.frontendUrl}/admin/settings`, footer: "You get this because you are a super administrator on ChooLink." });
    return { key, pending: true, requestId: id, value: before };
  },

  async list() {
    const db = await getDataSource();
    const rows = rowsOf<RequestRow>(await db.query(
      `SELECT r.*, u.first_name || ' ' || u.last_name AS requester, d.first_name || ' ' || d.last_name AS decider FROM setting_change_requests r
         JOIN users u ON u.id = r.requested_by_user_id LEFT JOIN users d ON d.id = r.decided_by_user_id
        ORDER BY (r.status = 'PENDING') DESC, r.created_at DESC LIMIT 30`));
    return rows.map((r) => ({ ...dto(r), status: r.status === "PENDING" && new Date(r.expires_at).getTime() <= Date.now() ? "EXPIRED" : r.status }));
  },

  async decide(actor: Actor, id: string, decision: "APPROVE" | "REJECT" | "CANCEL", note: string | undefined, meta: RequestMeta) {
    if (!isSuperAdmin(actor)) throw Errors.forbidden("Only a super administrator can decide this.");
    const db = await getDataSource();
    const outcome = await db.transaction(async (m) => {
      const r = rowsOf<RequestRow>(await m.query(`SELECT r.*, '' AS requester, NULL AS decider FROM setting_change_requests r WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!r) throw Errors.notFound("Setting change");
      if (r.status !== "PENDING") throw Errors.invalidState(`This change was already ${r.status.toLowerCase()}.`);
      if (new Date(r.expires_at).getTime() <= Date.now()) { await m.query(`UPDATE setting_change_requests SET status = 'EXPIRED' WHERE id = $1`, [id]); throw Errors.invalidState("This change request expired. Ask again."); }
      const own = r.requested_by_user_id === actor.userId;
      if (decision === "CANCEL" && !own) throw Errors.forbidden("Only the person who asked can cancel the request.");
      if (decision !== "CANCEL" && own) throw Errors.forbidden("You cannot approve or reject your own request: a second super administrator has to.");
      if (decision === "REJECT" && !note) throw Errors.validation([{ field: "note", message: "Say why you are rejecting it" }]);
      const status = decision === "APPROVE" ? "APPLIED" : decision === "REJECT" ? "REJECTED" : "CANCELLED";
      if (decision === "APPROVE") {
        const requester = rowsOf<{ first_name: string; last_name: string }>(await m.query(`SELECT first_name, last_name FROM users WHERE id = $1`, [r.requested_by_user_id]))[0];
        // The request row stays locked until this transaction ends, so a second approver waits and then sees APPLIED.
        await PlatformSettingService.update(actor, r.setting_key, r.new_value, meta, { label: `asked by ${requester?.first_name ?? "an administrator"} ${requester?.last_name ?? ""}, approved by ${actor.firstName} ${actor.lastName}`.replace(/\s+/g, " ").trim() });
      }
      await m.query(`UPDATE setting_change_requests SET status = $2, decided_by_user_id = $3, decided_at = now(), note = $4 WHERE id = $1`, [id, status, actor.userId, note ?? null]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.SETTING_CHANGE_DECIDED, entityType: "setting_change_requests", entityId: id,
        summary: `${status === "APPLIED" ? "Approved" : status === "REJECTED" ? "Rejected" : "Cancelled"} the change of ${r.setting_key}`, newValues: { status, note: note ?? null }, meta }, m);
      if (!own) await notify(m, { type: "ADMIN_ALERT", userIds: [r.requested_by_user_id], title: `Your change to ${r.setting_key} was ${status === "APPLIED" ? "approved" : "rejected"}`.slice(0, 120), url: "/admin/settings",
        body: (status === "APPLIED" ? `${actor.firstName} ${actor.lastName} approved it; it is in effect now.` : `${actor.firstName} ${actor.lastName} rejected it: ${note}`).slice(0, 500),
        data: { kind: "setting_change_decided", requestId: id, status }, dedupeKey: `setting-request-decided:${id}`, push: { urgency: "normal" } });
      return { id, status };
    });
    dispatchAfterCommit();
    return outcome;
  },

  /** Cron: requests nobody decided within 7 days expire. */
  async expireDue(): Promise<number> {
    const db = await getDataSource();
    return rowsOf(await db.query(`UPDATE setting_change_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= now() RETURNING id`)).length;
  },
};
