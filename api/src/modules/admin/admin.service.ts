import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { RoleCode } from "@/lib/auth/permissions";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { bpsToPercent, formatGhs, percentToBps, rowsOf } from "@/lib/money/money";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { saveImage } from "@/lib/storage/imageUpload";
import { LOGO_COMPRESSION } from "@/lib/storage/createWithImages";
import { EmailService } from "@/lib/email/email.service";
import { actorLabel, emailSuperAdmins } from "@/lib/email/superAdminAlert";
import { dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { slugify, slugWithSuffix } from "@/utils/helpers/slug";
import { revokeAllSessions } from "@/modules/auth/session.service";
import { PayoutService, loadHours, loadVendor, privateVendorDto, type ZoneRow } from "@/modules/vendor/vendor.service";

type Page = { page: number; limit: number; skip: number };
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

async function ownerIds(vendorId: string): Promise<string[]> {
  const db = await getDataSource();
  return ((await db.query(`SELECT user_id FROM vendor_members WHERE vendor_id = $1`, [vendorId])) as { user_id: string }[]).map((r) => r.user_id);
}

export const AdminUserService = {
  async list(q: Page & { search?: string; status?: string; kind?: "customer" | "vendor" | "admin" }) {
    const db = await getDataSource();
    const where = ["u.deleted_at IS NULL"]; const args: unknown[] = [];
    if (q.search) { args.push(like(q.search)); where.push(`(u.first_name || ' ' || u.last_name ILIKE $${args.length} OR u.phone ILIKE $${args.length} OR u.email ILIKE $${args.length})`); }
    if (q.status) { args.push(q.status); where.push(`u.status = $${args.length}`); }
    if (q.kind === "admin") where.push(`EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)`);
    if (q.kind === "vendor") where.push(`EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id)`);
    if (q.kind === "customer") where.push(`NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)`);
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM users u WHERE ${w}`, args))[0].n;
    const rows = (await db.query(
      `SELECT u.id, u.first_name, u.last_name, u.phone, u.email, u.status, u.phone_verified_at, u.last_login_at, u.created_at,
              (SELECT count(*)::int FROM orders o WHERE o.customer_user_id = u.id AND o.paid_at IS NOT NULL) AS paid_orders,
              COALESCE((SELECT array_agg(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '{}') AS roles,
              COALESCE((SELECT json_agg(json_build_object('vendorId', vm.vendor_id, 'role', vm.role)) FROM vendor_members vm WHERE vm.user_id = u.id), '[]'::json) AS vendors
         FROM users u WHERE ${w} ORDER BY u.created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip])) as Record<string, unknown>[];
    return { items: rows.map(userDto), meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async get(id: string) {
    const db = await getDataSource();
    const u = (await db.query(
      `SELECT u.*, (SELECT count(*)::int FROM orders o WHERE o.customer_user_id = u.id AND o.paid_at IS NOT NULL) AS paid_orders,
              COALESCE((SELECT array_agg(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '{}') AS roles,
              COALESCE((SELECT json_agg(json_build_object('vendorId', vm.vendor_id, 'role', vm.role)) FROM vendor_members vm WHERE vm.user_id = u.id), '[]'::json) AS vendors
         FROM users u WHERE u.id = $1 AND u.deleted_at IS NULL`, [id])) as Record<string, unknown>[];
    if (!u[0]) throw Errors.notFound("User");
    return userDto(u[0]);
  },

  async setActive(actor: Actor, id: string, active: boolean, reason: string | null, meta: RequestMeta) {
    if (id === actor.userId) throw Errors.invalidState("You cannot change your own account status");
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const u = rowsOf<{ id: string; status: string }>(await m.query(`SELECT id, status FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id]))[0];
      if (!u) throw Errors.notFound("User");
      if (!active) {
        const lastSuper = rowsOf<{ n: number }>(await m.query(
          `SELECT count(*)::int AS n FROM users x JOIN user_roles ur ON ur.user_id = x.id JOIN roles r ON r.id = ur.role_id AND r.code = $2
            WHERE x.status = 'ACTIVE' AND x.id <> $1`, [id, RoleCode.SUPER_ADMIN]))[0].n === 0
          && rowsOf(await m.query(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.code = $2 WHERE ur.user_id = $1`, [id, RoleCode.SUPER_ADMIN])).length > 0;
        if (lastSuper) throw appError(ErrorCodes.LAST_ADMIN_PROTECTED, "The last active super administrator cannot be deactivated", 409, "last_admin_protected");
        if (u.status !== "ACTIVE") throw Errors.invalidState("This account is not active");
        await m.query(`UPDATE users SET status = 'DEACTIVATED', status_reason = $2 WHERE id = $1`, [id, reason]);
        await revokeAllSessions(m, id, "DEACTIVATED");
      } else {
        if (u.status !== "DEACTIVATED") throw Errors.invalidState("Only a deactivated account can be reactivated");
        await m.query(`UPDATE users SET status = 'ACTIVE', status_reason = NULL WHERE id = $1`, [id]);
      }
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ACCOUNT, action: active ? AuditAction.USER_REACTIVATED : AuditAction.USER_DEACTIVATED, entityType: "users", entityId: id, summary: reason ?? undefined, meta }, m);
    });
    return this.get(id);
  },
};

function userDto(u: Record<string, unknown>) {
  return {
    id: u.id, firstName: u.first_name, lastName: u.last_name, phone: u.phone, email: u.email, status: u.status, phoneVerified: !!u.phone_verified_at,
    lastLoginAt: u.last_login_at, createdAt: u.created_at, paidOrders: u.paid_orders, roles: u.roles, vendors: u.vendors, statusReason: u.status_reason ?? null,
  };
}

/** Administrator accounts: invited by email, they set their own (strong) password through the link. */
export const AdminStaffService = {
  async roles() {
    const db = await getDataSource();
    return (await db.query(
      `SELECT r.id, r.code, r.name, r.description, r.is_active AS "isActive", COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
         FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id GROUP BY r.id ORDER BY r.code`)) as Record<string, unknown>[];
  },
  async permissions() {
    const db = await getDataSource();
    return (await db.query(`SELECT code, name, group_key AS "group", group_label AS "groupLabel", group_order AS "groupOrder" FROM permissions ORDER BY group_order, sort_order, code`)) as Record<string, unknown>[];
  },

  async create(actor: Actor, input: { firstName: string; lastName: string; email: string; phone: string | null; roleIds: string[] }, meta: RequestMeta) {
    const db = await getDataSource();
    const token = randomToken(32);
    const id = await db.transaction(async (m) => {
      const taken = rowsOf(await m.query(`SELECT 1 FROM users WHERE (email = $1 OR ($2::text IS NOT NULL AND phone = $2)) AND deleted_at IS NULL`, [input.email, input.phone]));
      if (taken.length) throw appError(ErrorCodes.EMAIL_TAKEN, "An account with this email or phone already exists. Give that person a role instead.", 409, "email_taken");
      const roles = rowsOf<{ id: string }>(await m.query(`SELECT id FROM roles WHERE id = ANY($1::uuid[]) AND is_active`, [input.roleIds]));
      if (roles.length !== input.roleIds.length || !roles.length) throw appError(ErrorCodes.ROLE_ASSIGNMENT_INVALID, "Choose at least one valid administrator role", 400, "role_assignment_invalid");
      const u = rowsOf<{ id: string }>(await m.query(
        `INSERT INTO users (first_name, last_name, email, phone, status) VALUES ($1,$2,$3,$4,'PENDING_ACTIVATION') RETURNING id`,
        [input.firstName, input.lastName, input.email, input.phone]))[0];
      for (const r of roles) await m.query(`INSERT INTO user_roles (user_id, role_id, assigned_by_user_id) VALUES ($1,$2,$3)`, [u.id, r.id, actor.userId]);
      await m.query(`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,'ACCOUNT_ACTIVATION',$2, now() + make_interval(hours => $3))`, [u.id, sha256Hex(token), env.activationTokenTtlHours]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ACCOUNT, action: AuditAction.ADMIN_CREATED, entityType: "users", entityId: u.id, newValues: { email: input.email, roles: input.roleIds }, meta }, m);
      return u.id;
    });
    void EmailService.sendAdminActivation(input.email, { firstName: input.firstName, activationUrl: `${env.frontendUrl}/admin/activate?token=${token}`, expiresInHours: env.activationTokenTtlHours });
    return AdminUserService.get(id);
  },

  async resendActivation(actor: Actor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    const token = randomToken(32);
    const u = await db.transaction(async (m) => {
      const row = rowsOf<{ id: string; email: string; first_name: string }>(await m.query(`SELECT id, email, first_name FROM users WHERE id = $1 AND status = 'PENDING_ACTIVATION'`, [id]))[0];
      if (!row) throw Errors.invalidState("Only an account waiting for activation can be sent a new link");
      await m.query(`UPDATE user_tokens SET revoked_at = now() WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [id]);
      await m.query(`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,'ACCOUNT_ACTIVATION',$2, now() + make_interval(hours => $3))`, [id, sha256Hex(token), env.activationTokenTtlHours]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ACCOUNT, action: AuditAction.ADMIN_ACTIVATION_RESENT, entityType: "users", entityId: id, meta }, m);
      return row;
    });
    void EmailService.sendAdminActivation(u.email, { firstName: u.first_name, activationUrl: `${env.frontendUrl}/admin/activate?token=${token}`, expiresInHours: env.activationTokenTtlHours });
  },

  /** Replaces a person's administrator roles. An empty list removes administrator access (the person stays a customer). */
  async setRoles(actor: Actor, id: string, roleIds: string[], meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const roles = rowsOf<{ id: string; code: string }>(await m.query(`SELECT id, code FROM roles WHERE id = ANY($1::uuid[]) AND is_active`, [roleIds]));
      if (roles.length !== roleIds.length) throw appError(ErrorCodes.ROLE_ASSIGNMENT_INVALID, "Some roles are not valid", 400, "role_assignment_invalid");
      const losesSuper = !roles.some((r) => r.code === RoleCode.SUPER_ADMIN)
        && rowsOf(await m.query(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.code = $2 WHERE ur.user_id = $1`, [id, RoleCode.SUPER_ADMIN])).length > 0;
      if (losesSuper) {
        const others = rowsOf<{ n: number }>(await m.query(`SELECT count(*)::int AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.code = $2 JOIN users u ON u.id = ur.user_id AND u.status = 'ACTIVE' WHERE ur.user_id <> $1`, [id, RoleCode.SUPER_ADMIN]))[0].n;
        if (!others) throw appError(ErrorCodes.LAST_ADMIN_PROTECTED, "The last super administrator must keep that role", 409, "last_admin_protected");
      }
      await m.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
      for (const r of roles) await m.query(`INSERT INTO user_roles (user_id, role_id, assigned_by_user_id) VALUES ($1,$2,$3)`, [id, r.id, actor.userId]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ACCOUNT, action: AuditAction.ADMIN_ROLES_CHANGED, entityType: "users", entityId: id, newValues: { roles: roles.map((r) => r.code) }, meta }, m);
    });
    return AdminUserService.get(id);
  },
};

export const AdminVendorService = {
  async list(q: Page & { status?: string; search?: string; payoutStatus?: string }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { args.push(q.status); where.push(`v.status = $${args.length}`); }
    if (q.payoutStatus) { args.push(q.payoutStatus); where.push(`v.payout_status = $${args.length}`); }
    if (q.search) { args.push(like(q.search)); where.push(`(v.name ILIKE $${args.length} OR v.phone ILIKE $${args.length} OR v.town ILIKE $${args.length})`); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM vendors v ${w}`, args))[0].n;
    const rows = (await db.query(
      `SELECT v.id, v.name, v.slug, v.phone, v.town, v.area, v.status, v.payout_status, v.logo_key, v.created_at, v.verified_at, v.commission_rate_bps_override, v.is_test_vendor,
              (SELECT count(*)::int FROM meals m WHERE m.vendor_id = v.id AND NOT m.is_archived) AS meals,
              (SELECT count(*)::int FROM orders o WHERE o.vendor_id = v.id AND o.paid_at IS NOT NULL) AS paid_orders
         FROM vendors v ${w} ORDER BY CASE v.status WHEN 'PENDING_REVIEW' THEN 0 WHEN 'CHANGES_REQUESTED' THEN 1 ELSE 2 END, v.created_at DESC
        LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip])) as Record<string, unknown>[];
    return {
      items: rows.map((v) => ({ id: v.id, name: v.name, slug: v.slug, phone: v.phone, town: v.town, area: v.area, status: v.status, payoutStatus: v.payout_status,
        logoUrl: resolveImageUrl(v.logo_key as string | null), meals: v.meals, paidOrders: v.paid_orders, commissionRatePercent: bpsToPercent(v.commission_rate_bps_override as number | null), createdAt: v.created_at, verifiedAt: v.verified_at, isTestVendor: !!v.is_test_vendor })),
      meta: buildPaginationMeta(total, q.page, q.limit),
    };
  },

  async get(id: string) {
    const db = await getDataSource();
    const v = await loadVendor(db, id);
    const zones = (await db.query(`SELECT * FROM delivery_zones WHERE vendor_id = $1 ORDER BY sort_order`, [id])) as ZoneRow[];
    const members = (await db.query(`SELECT vm.role, u.id AS "userId", u.first_name AS "firstName", u.last_name AS "lastName", u.phone FROM vendor_members vm JOIN users u ON u.id = vm.user_id WHERE vm.vendor_id = $1`, [id])) as Record<string, unknown>[];
    return { ...privateVendorDto(v, await loadHours(db, id), zones), commissionRatePercentOverride: bpsToPercent(v.commission_rate_bps_override), subaccountCode: v.paystack_subaccount_code, isTestVendor: !!v.is_test_vendor, members };
  },

  /** Review decisions. Approving also creates the Paystack payout subaccount; the vendor sells once both are done. */
  async review(actor: Actor, id: string, decision: "approve" | "reject" | "request_changes" | "suspend" | "reactivate", note: string | null, meta: RequestMeta) {
    const db = await getDataSource();
    const from: Record<typeof decision, string[]> = {
      approve: ["PENDING_REVIEW", "CHANGES_REQUESTED"], reject: ["PENDING_REVIEW", "CHANGES_REQUESTED"], request_changes: ["PENDING_REVIEW"],
      suspend: ["VERIFIED"], reactivate: ["SUSPENDED"],
    };
    const to = { approve: "VERIFIED", reject: "REJECTED", request_changes: "CHANGES_REQUESTED", suspend: "SUSPENDED", reactivate: "VERIFIED" }[decision];
    const action = { approve: AuditAction.VENDOR_APPROVED, reject: AuditAction.VENDOR_REJECTED, request_changes: AuditAction.VENDOR_CHANGES_REQUESTED, suspend: AuditAction.VENDOR_SUSPENDED, reactivate: AuditAction.VENDOR_REACTIVATED }[decision];
    await db.transaction(async (m) => {
      const v = await loadVendor(m, id, true);
      if (!from[decision].includes(v.status)) throw Errors.invalidState(`A ${v.status.toLowerCase().replace(/_/g, " ")} vendor cannot be given this decision`);
      // The owner must have accepted the vendor refund policy (any version: a newer one is asked for in the dashboard, not here).
      if (decision === "approve" && v.refund_policy_version === null) {
        throw Errors.invalidState("The owner has not accepted the vendor refund policy yet. Ask for changes so they can accept it, then approve.", ErrorCodes.REFUND_POLICY_NOT_ACCEPTED);
      }
      await m.query(`UPDATE vendors SET status = $2, review_note = $3, reviewed_by_user_id = $4, reviewed_at = now(), verified_at = CASE WHEN $2::varchar = 'VERIFIED' THEN COALESCE(verified_at, now()) ELSE verified_at END WHERE id = $1`,
        [id, to, note, actor.userId]);
      if (decision === "suspend") await m.query(`UPDATE promotions SET is_active = false WHERE vendor_id = $1 OR meal_id IN (SELECT id FROM meals WHERE vendor_id = $1)`, [id]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: id, category: AuditCategory.VENDOR, action, entityType: "vendors", entityId: id, summary: note ?? undefined, meta }, m);
      const messages = {
        approve: ["You're approved!", `${v.name} is verified on ChooLink. Once your payout account is active, customers can order from you.`],
        reject: ["Application not approved", `We could not approve ${v.name}${note ? `: ${note}` : "."}`],
        request_changes: ["Please update your application", note ?? "ChooLink asked for changes to your application."],
        suspend: [`${v.name} is suspended`, `Customers cannot order from you for now${note ? `: ${note}` : "."} Orders already paid must still be completed.`],
        reactivate: [`${v.name} is active again`, "Customers can order from you again."],
      }[decision];
      await notify(m, { type: NotificationType.VENDOR_APPLICATION_UPDATE, userIds: await ownerIds(id), vendorId: id, title: messages[0], body: messages[1], url: "/vendor",
        dedupeKey: `vendor-review:${id}:${decision}:${Date.now()}`, sms: { to: [v.phone], body: `ChooLink: ${messages[0]} ${messages[1]}`.slice(0, 300) } });
    });
    dispatchAfterCommit();
    const payout = decision === "approve" || decision === "reactivate" ? await PayoutService.activate(id, actor.userId, meta) : null;
    return { vendor: await this.get(id), payout };
  },

  async retryPayout(actor: Actor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    const v = await loadVendor(db, id);
    if (v.status !== "VERIFIED") throw Errors.invalidState("Payouts are set up for verified vendors only");
    return PayoutService.activate(id, actor.userId, meta);
  },

  /** `ratePercent` as people type it (8 = 8%); stored in basis points. null = back to the platform rate. */
  async setCommission(actor: Actor, id: string, ratePercent: number | null, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const v = await loadVendor(m, id, true);
      await m.query(`UPDATE vendors SET commission_rate_bps_override = $2 WHERE id = $1`, [id, ratePercent === null ? null : percentToBps(ratePercent)]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_COMMISSION_CHANGED, entityType: "vendors", entityId: id,
        oldValues: { ratePercent: bpsToPercent(v.commission_rate_bps_override) }, newValues: { ratePercent }, summary: "Applies to new orders only", meta }, m);
    });
    return this.get(id);
  },

  /** The vendor paid back money owed after refunds (e.g. by Mobile Money to ChooLink). */
  async recordRecoveryPayment(actor: Actor, id: string, amount: number, note: string, meta: RequestMeta) {
    const db = await getDataSource();
    let alert: { vendor: string; owedAfter: number } | null = null;
    await db.transaction(async (m) => {
      const vend = await loadVendor(m, id, true);
      const due = rowsOf<{ due: string }>(await m.query(
        `SELECT COALESCE(sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END), 0)::text AS due
           FROM ledger_entries WHERE vendor_id = $1 AND entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED')`, [id]))[0];
      if (amount > Number(due.due)) throw Errors.validation([{ field: "amountGhs", message: `The vendor owes ${formatGhs(Math.max(0, Number(due.due)))} at most` }]);
      await m.query(`INSERT INTO ledger_entries (entry_type, vendor_id, amount_pesewas, note, created_by_user_id) VALUES ('VENDOR_RECOVERY_SETTLED',$1,$2,$3,$4)`, [id, amount, note, actor.userId]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: id, category: AuditCategory.PAYMENT, action: AuditAction.VENDOR_RECOVERY_SETTLED, entityType: "vendors", entityId: id, summary: `${formatGhs(amount)}: ${note}`, meta }, m);
      const st = await VendorDebtService.onReduced(m, id, `${formatGhs(amount)} repaid by hand`);
      alert = { vendor: vend.name, owedAfter: Math.max(0, Number(due.due) - amount) };
      const ownerIds = (await m.query(`SELECT user_id FROM vendor_members WHERE vendor_id = $1 AND role = 'OWNER'`, [id]) as { user_id: string }[]).map((r) => r.user_id);
      await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerIds, title: `We received ${formatGhs(amount)}, thank you`,
        body: st && st.owed > 0 ? `ChooLink recorded your repayment of ${formatGhs(amount)}. You still owe ${formatGhs(st.owed)}.` : `ChooLink recorded your repayment of ${formatGhs(amount)}. You owe nothing now.`,
        url: "/vendor/balance", dedupeKey: `debt-repaid:${id}:${Date.now()}` });
    });
    dispatchAfterCommit();
    if (alert) {
      const a = alert as { vendor: string; owedAfter: number };
      await emailSuperAdmins({ subject: `${env.appName}: repayment recorded by hand for ${a.vendor}`, title: "A repayment was recorded by hand",
        intro: `${actorLabel(actor)} recorded ${formatGhs(amount)} as repaid by ${a.vendor} (note: ${note}). The vendor now owes ${formatGhs(a.owedAfter)}. No money moves through Paystack when this is recorded, so check that it was really received.`,
        actionLabel: "Open the vendor", actionUrl: `${env.frontendUrl}/admin/vendors/${id}` });
    }
    return VendorDebtService.adminList({ vendorId: id });
  },

  /**
   * An administrator forgives (part of) what a vendor owes, with a reason that is kept in the audit log and on the ledger entry.
   * It is NOT a repayment: nothing was received, so no "thank you" is sent. `amount` null forgives everything owed.
   * The vendor row is locked first (like recordRecoveryPayment), so two administrators cannot forgive the same money twice.
   */
  async waiveDebt(actor: Actor, id: string, amount: number | null, reason: string, meta: RequestMeta) {
    const db = await getDataSource();
    let alert: { vendor: string; take: number; due: number } | null = null;
    await db.transaction(async (m) => {
      const vend = await loadVendor(m, id, true);
      const due = Math.max(0, Number(rowsOf<{ due: string }>(await m.query(
        `SELECT COALESCE(sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END), 0)::text AS due
           FROM ledger_entries WHERE vendor_id = $1 AND entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED')`, [id]))[0].due));
      if (due <= 0) throw appError(ErrorCodes.INVALID_STATE, "This vendor owes nothing, so there is nothing to waive.", 409, "nothing_owed");
      const take = amount ?? due;
      if (take <= 0 || take > due) throw Errors.validation([{ field: "amountGhs", message: `Between GH₵0.01 and ${formatGhs(due)} can be waived` }]);
      await m.query(`INSERT INTO ledger_entries (entry_type, vendor_id, amount_pesewas, note, created_by_user_id) VALUES ('VENDOR_RECOVERY_WAIVED',$1,$2,$3,$4)`, [id, take, `Waived: ${reason}`.slice(0, 300), actor.userId]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: id, category: AuditCategory.PAYMENT, action: AuditAction.VENDOR_DEBT_WAIVED, entityType: "vendors", entityId: id,
        summary: `Waived ${formatGhs(take)} of ${formatGhs(due)} owed: ${reason}`, oldValues: { owed: due }, newValues: { owed: due - take, waived: take, reason }, meta }, m);
      await VendorDebtService.onReduced(m, id, `${formatGhs(take)} waived by ChooLink`);
      alert = { vendor: vend.name, take, due };
      const ownerIds = (await m.query(`SELECT user_id FROM vendor_members WHERE vendor_id = $1 AND role = 'OWNER'`, [id]) as { user_id: string }[]).map((r) => r.user_id);
      await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerIds, title: `${formatGhs(take)} removed from what you owe`,
        body: due - take > 0 ? `ChooLink cancelled ${formatGhs(take)} of what you owed after a refund. You still owe ${formatGhs(due - take)}.` : `ChooLink cancelled the ${formatGhs(take)} you owed after a refund. You owe nothing now.`,
        url: "/vendor/balance", dedupeKey: `debt-waived:${id}:${Date.now()}` });
    });
    dispatchAfterCommit();
    if (alert) {
      const a = alert as { vendor: string; take: number; due: number };
      await emailSuperAdmins({ subject: `${env.appName}: ${formatGhs(a.take)} of ${a.vendor}'s debt was waived`, title: "A vendor's debt was waived",
        intro: `${actorLabel(actor)} waived ${formatGhs(a.take)} of the ${formatGhs(a.due)} that ${a.vendor} owed. Reason given: ${reason}. ${a.due - a.take > 0 ? `${a.vendor} still owes ${formatGhs(a.due - a.take)}.` : `${a.vendor} now owes nothing.`} ChooLink gives up this money, so check that the reason is right.`,
        actionLabel: "Open the vendor", actionUrl: `${env.frontendUrl}/admin/vendors/${id}` });
    }
    return VendorDebtService.status(id);
  },

  /** Marks a store as a test store: payout problems of test stores are not alerted to administrators. */
  async setTestVendor(actor: Actor, id: string, isTest: boolean, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const v = await loadVendor(m, id, true);
      await m.query(`UPDATE vendors SET is_test_vendor = $2 WHERE id = $1`, [id, isTest]);
      await writeAuditLog({ actorUserId: actor.userId, vendorId: id, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_TEST_FLAG_CHANGED, entityType: "vendors", entityId: id,
        summary: isTest ? "Marked as a test store" : "No longer a test store", meta }, m);
      void v;
    });
    return { vendorId: id, isTestVendor: isTest };
  },
};

export const CatalogService = {
  async categories() {
    const db = await getDataSource();
    const rows = (await db.query(`SELECT c.*, (SELECT count(*)::int FROM meals m WHERE m.category_id = c.id AND NOT m.is_archived) AS meals FROM categories c ORDER BY c.sort_order, c.name`)) as Record<string, unknown>[];
    return rows.map((c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description, imageUrl: resolveImageUrl(c.image_key as string | null), sortOrder: c.sort_order, isActive: c.is_active, meals: c.meals }));
  },
  async saveCategory(actor: Actor, input: { name: string; description?: string | null; sortOrder?: number; isActive?: boolean }, id?: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      if (id) {
        const r = rowsOf(await m.query(`UPDATE categories SET name = $2, description = $3, sort_order = COALESCE($4, sort_order), is_active = COALESCE($5, is_active) WHERE id = $1 RETURNING id`,
          [id, input.name, input.description ?? null, input.sortOrder ?? null, input.isActive ?? null]));
        if (!r.length) throw Errors.notFound("Category");
      } else {
        let slug = slugify(input.name);
        if (rowsOf(await m.query(`SELECT 1 FROM categories WHERE slug = $1`, [slug])).length) slug = slugWithSuffix(slug);
        await m.query(`INSERT INTO categories (name, slug, description, sort_order) VALUES ($1,$2,$3,$4)`, [input.name, slug, input.description ?? null, input.sortOrder ?? 0]);
      }
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.MENU, action: AuditAction.CATEGORY_SAVED, entityType: "categories", entityId: id, summary: input.name }, m);
    });
    return this.categories();
  },
  async setCategoryImage(actor: Actor, id: string, file: { buffer: Buffer; originalName: string }) {
    const db = await getDataSource();
    const c = rowsOf<{ image_key: string | null }>(await db.query(`SELECT image_key FROM categories WHERE id = $1`, [id]))[0];
    if (!c) throw Errors.notFound("Category");
    await saveImage({ file, folder: `categories/${id}`, compress: LOGO_COMPRESSION, previousKey: c.image_key, persist: (key) => db.query(`UPDATE categories SET image_key = $2 WHERE id = $1`, [id, key]) });
    await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.MENU, action: AuditAction.CATEGORY_SAVED, entityType: "categories", entityId: id, summary: "Image changed" });
    return this.categories();
  },

  async promotions() {
    const db = await getDataSource();
    return (await db.query(
      `SELECT p.id, p.kind, p.label, p.starts_at AS "startsAt", p.ends_at AS "endsAt", p.sort_order AS "sortOrder", p.is_active AS "isActive", p.meal_id AS "mealId",
              m.name AS "mealName", COALESCE(p.vendor_id, m.vendor_id) AS "vendorId", COALESCE(v.name, mv.name) AS "vendorName",
              (p.is_active AND p.starts_at <= now() AND (p.ends_at IS NULL OR p.ends_at > now())) AS live
         FROM promotions p LEFT JOIN meals m ON m.id = p.meal_id LEFT JOIN vendors mv ON mv.id = m.vendor_id LEFT JOIN vendors v ON v.id = p.vendor_id
        ORDER BY live DESC, p.kind, p.sort_order`)) as Record<string, unknown>[];
  },
  async savePromotion(actor: Actor, input: { kind: "FEATURED_MEAL" | "FEATURED_VENDOR"; mealId?: string | null; vendorId?: string | null; label: "PICKED_BY_CHOOLINK" | "SPONSORED"; startsAt?: Date | null; endsAt?: Date | null; sortOrder?: number; isActive?: boolean }, id?: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      if (input.kind === "FEATURED_MEAL" && !rowsOf(await m.query(`SELECT 1 FROM meals WHERE id = $1 AND NOT is_archived`, [input.mealId])).length) throw Errors.validation([{ field: "mealId", message: "mealId must be a meal on the menu" }]);
      if (input.kind === "FEATURED_VENDOR" && !rowsOf(await m.query(`SELECT 1 FROM vendors WHERE id = $1 AND status = 'VERIFIED'`, [input.vendorId])).length) throw Errors.validation([{ field: "vendorId", message: "vendorId must be a verified vendor" }]);
      const vals = [input.kind, input.kind === "FEATURED_MEAL" ? input.mealId : null, input.kind === "FEATURED_VENDOR" ? input.vendorId : null, input.label, input.startsAt ?? new Date(), input.endsAt ?? null, input.sortOrder ?? 0, input.isActive ?? true];
      if (id) {
        const r = rowsOf(await m.query(`UPDATE promotions SET kind=$2, meal_id=$3, vendor_id=$4, label=$5, starts_at=$6, ends_at=$7, sort_order=$8, is_active=$9 WHERE id=$1 RETURNING id`, [id, ...vals]));
        if (!r.length) throw Errors.notFound("Promotion");
      } else {
        await m.query(`INSERT INTO promotions (kind, meal_id, vendor_id, label, starts_at, ends_at, sort_order, is_active, created_by_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [...vals, actor.userId]);
      }
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.PROMOTION_SAVED, entityType: "promotions", entityId: id, newValues: { ...input } }, m);
    });
    return this.promotions();
  },
  async deletePromotion(actor: Actor, id: string) {
    const db = await getDataSource();
    const r = rowsOf(await db.query(`DELETE FROM promotions WHERE id = $1 RETURNING id`, [id]));
    if (!r.length) throw Errors.notFound("Promotion");
    await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PLATFORM, action: AuditAction.PROMOTION_SAVED, entityType: "promotions", entityId: id, summary: "Deleted" });
  },
};

export const AuditService = {
  async list(q: Page & { action?: string; category?: string; actorUserId?: string; vendorId?: string; entityType?: string; entityId?: string; from?: Date; to?: Date }) {
    const db = await getDataSource();
    const where: string[] = []; const args: unknown[] = [];
    const add = (col: string, v: unknown, op = "=") => { if (v === undefined) return; args.push(v); where.push(`${col} ${op} $${args.length}`); };
    add("a.action", q.action); add("a.action_category", q.category); add("a.actor_user_id", q.actorUserId); add("a.vendor_id", q.vendorId);
    add("a.entity_type", q.entityType); add("a.entity_id", q.entityId); add("a.created_at", q.from, ">="); add("a.created_at", q.to, "<");
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM audit_logs a ${w}`, args))[0].n;
    const rows = (await db.query(
      `SELECT a.id, a.actor_type AS "actorType", a.actor_user_id AS "actorUserId", u.first_name || ' ' || u.last_name AS "actorName", a.vendor_id AS "vendorId",
              a.action_category AS category, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.summary, a.ip_address AS "ipAddress", a.created_at AS "createdAt"
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id ${w} ORDER BY a.created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip])) as Record<string, unknown>[];
    return { items: rows, meta: buildPaginationMeta(total, q.page, q.limit) };
  },
  async get(id: string) {
    const db = await getDataSource();
    const r = (await db.query(
      `SELECT a.id, a.actor_type AS "actorType", a.actor_user_id AS "actorUserId", u.first_name || ' ' || u.last_name AS "actorName", a.vendor_id AS "vendorId",
              a.action_category AS category, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.summary, a.old_values AS "oldValues", a.new_values AS "newValues",
              a.ip_address AS "ipAddress", a.user_agent AS "userAgent", a.request_id AS "requestId", a.created_at AS "createdAt"
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id WHERE a.id = $1`, [id])) as Record<string, unknown>[];
    if (!r[0]) throw Errors.notFound("Audit entry");
    return r[0];
  },
};
