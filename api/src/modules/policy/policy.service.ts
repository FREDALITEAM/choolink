import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import type { RequestMeta } from "@/lib/auth/actor";

export const PolicyKind = { VENDOR_REFUND_POLICY: "VENDOR_REFUND_POLICY" } as const;
export type PolicyKindName = (typeof PolicyKind)[keyof typeof PolicyKind];

interface PolicyRow { id: string; kind: PolicyKindName; version: number; title: string; summary: string; body: string; published_at: Date; published_by_user_id: string | null }

export const policyDto = (p: PolicyRow) => ({ id: p.id, kind: p.kind, version: p.version, title: p.title, summary: p.summary, body: p.body, publishedAt: p.published_at });

/** Error the app answers by fetching the current policy again and showing it (the version the person read is no longer current). */
const outdated = (current: number) => appError(ErrorCodes.POLICY_VERSION_OUTDATED,
  `The refund policy was updated (version ${current}). Please read the new version and accept it.`, 409, "policy_version_outdated");

/**
 * Versioned policies vendors must accept (today: the vendor refund policy). Published versions are immutable (database trigger);
 * the highest version is current. Every acceptance is stored with who, when, IP and browser, and the vendor row keeps the latest
 * accepted version for quick checks.
 */
export const PolicyService = {
  async current(kind: PolicyKindName, m?: EntityManager): Promise<PolicyRow> {
    const runner = m ?? (await getDataSource());
    const p = rowsOf<PolicyRow>(await runner.query(`SELECT * FROM policy_documents WHERE kind = $1 ORDER BY version DESC LIMIT 1`, [kind]))[0];
    if (!p) throw Errors.notFound("Policy");
    return p;
  },

  async currentDto(kind: PolicyKindName) { return policyDto(await this.current(kind)); },

  async version(kind: PolicyKindName, version: number) {
    const db = await getDataSource();
    const p = rowsOf<PolicyRow>(await db.query(`SELECT * FROM policy_documents WHERE kind = $1 AND version = $2`, [kind, version]))[0];
    if (!p) throw Errors.notFound("Policy version");
    return policyDto(p);
  },

  /**
   * Records that `userId` accepted `version` of the vendor refund policy for `vendorId`, inside the caller's transaction.
   * The version must be the current one (the person must have seen the text they agree to). Accepting twice is harmless.
   */
  async acceptVendorRefundPolicy(m: EntityManager, input: { vendorId: string; userId: string; version: number; meta: RequestMeta }) {
    const p = await this.current(PolicyKind.VENDOR_REFUND_POLICY, m);
    if (input.version !== p.version) throw outdated(p.version);
    const row = rowsOf<{ id: string }>(await m.query(
      `INSERT INTO policy_acceptances (policy_document_id, vendor_id, user_id, ip, user_agent) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (vendor_id, policy_document_id) DO NOTHING RETURNING id`,
      [p.id, input.vendorId, input.userId, input.meta.ip?.slice(0, 64) ?? null, input.meta.userAgent?.slice(0, 300) ?? null]))[0];
    await m.query(`UPDATE vendors SET refund_policy_version = $2, refund_policy_accepted_at = now() WHERE id = $1 AND (refund_policy_version IS NULL OR refund_policy_version < $2)`,
      [input.vendorId, p.version]);
    if (row) {
      await writeAuditLog({ actorUserId: input.userId, vendorId: input.vendorId, category: AuditCategory.VENDOR, action: AuditAction.POLICY_ACCEPTED, entityType: "policy_acceptances", entityId: row.id,
        summary: `Accepted the vendor refund policy, version ${p.version}`, newValues: { version: p.version }, meta: input.meta }, m);
    }
    return { version: p.version, acceptedAt: new Date() };
  },

  /** For the vendor dashboard: which version they accepted and whether they must accept a newer one. */
  async vendorStatus(m: EntityManager | null, v: { refund_policy_version: number | null; refund_policy_accepted_at: Date | null }) {
    const p = await this.current(PolicyKind.VENDOR_REFUND_POLICY, m ?? undefined);
    return { acceptedVersion: v.refund_policy_version, acceptedAt: v.refund_policy_accepted_at, currentVersion: p.version,
      needsAcceptance: v.refund_policy_version === null || v.refund_policy_version < p.version };
  },

  /** Administrator: every version, newest first, with how many vendors accepted each. */
  async history(kind: PolicyKindName) {
    const db = await getDataSource();
    const rows = rowsOf<PolicyRow & { acceptances: number; published_by_name: string | null }>(await db.query(
      `SELECT d.*, (SELECT count(*)::int FROM policy_acceptances a WHERE a.policy_document_id = d.id) AS acceptances,
              NULLIF(trim(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '') AS published_by_name
         FROM policy_documents d LEFT JOIN users u ON u.id = d.published_by_user_id WHERE d.kind = $1 ORDER BY d.version DESC`, [kind]));
    const pending = rowsOf<{ n: number }>(await db.query(
      `SELECT count(*)::int AS n FROM vendors WHERE status IN ('PENDING_REVIEW','CHANGES_REQUESTED','VERIFIED','SUSPENDED')
          AND (refund_policy_version IS NULL OR refund_policy_version < $1)`, [rows[0]?.version ?? 0]))[0].n;
    return { items: rows.map((r) => ({ ...policyDto(r), acceptances: r.acceptances, publishedByName: r.published_by_name })), vendorsYetToAcceptCurrent: pending };
  },

  /**
   * Administrator publishes a new version. It becomes current at once: new applications must accept it, and existing vendors are told
   * in the app (and by push) to read and accept it. Their store keeps working meanwhile; the dashboard shows a banner until they accept.
   */
  async publish(kind: PolicyKindName, input: { title: string; summary: string; body: string }, actorUserId: string, meta: RequestMeta) {
    const db = await getDataSource();
    const p = await db.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext('policy:' || $1))`, [kind]);
      const prev = rowsOf<{ v: number }>(await m.query(`SELECT COALESCE(max(version), 0)::int AS v FROM policy_documents WHERE kind = $1`, [kind]))[0].v;
      const row = rowsOf<PolicyRow>(await m.query(
        `INSERT INTO policy_documents (kind, version, title, summary, body, published_by_user_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [kind, prev + 1, input.title, input.summary, input.body, actorUserId]))[0];
      await writeAuditLog({ actorUserId, category: AuditCategory.PLATFORM, action: AuditAction.POLICY_PUBLISHED, entityType: "policy_documents", entityId: row.id,
        summary: `Published ${input.title}, version ${row.version}`, newValues: { kind, version: row.version }, meta }, m);
      const owners = (await m.query(
        `SELECT DISTINCT vm.user_id FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
          WHERE vm.role = 'OWNER' AND v.status IN ('PENDING_REVIEW','CHANGES_REQUESTED','VERIFIED','SUSPENDED')`)) as { user_id: string }[];
      await notify(m, { type: NotificationType.VENDOR_POLICY_UPDATE, userIds: owners.map((o) => o.user_id), title: "Our vendor refund policy was updated",
        body: `${input.summary} Please read version ${row.version} and accept it in your dashboard.`, url: "/vendor/refund-policy", dedupeKey: `policy:${kind}:${row.version}` });
      return row;
    });
    dispatchAfterCommit();
    return policyDto(p);
  },
};
