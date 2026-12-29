import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { buildPaginationMeta } from "@/lib/http/pagination";
import {
  EMAIL_SKIPS, SMS_SKIPS, PUSH_SKIPS, maskEmail, maskPhone,
  type AudienceGroup, type Channel, type GroupType, type Kind,
} from "./message.shared";

type Db = Pick<EntityManager, "query">;

/**
 * WHO a message goes to. Every group becomes one SELECT of (user, group, store); the groups are merged so a person who is in several
 * groups is one recipient, then each channel decides whether that person can be reached on it and says why not when they cannot.
 *
 *  - Administrator: an active account holding at least one active administrator role.
 *  - Vendor: the OWNER account of a store (and its staff when asked). "All" means the chosen store statuses (live stores by default) and
 *    never the platform's test stores; picking a store by hand always works.
 *  - Customer: an active account that is neither an administrator nor store staff (store people are reached through Vendors).
 *
 * Email needs a confirmed address; SMS needs a confirmed Ghana number (administrators' numbers are entered by a super administrator,
 * so they count as confirmed); promotional messages skip people who opted out. Only active, undeleted accounts are ever included.
 */
export const IS_ADMIN = `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.is_active WHERE ur.user_id = u.id)`;

interface Built { sql: string; params: unknown[] }

export function resolvedCte(groups: AudienceGroup[], kind: Kind, opts: { withDevices?: boolean } = {}): Built {
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const parts: string[] = [];
  for (const g of groups) {
    const picked = g.mode === "SELECTED";
    if (g.type === "ADMIN") {
      parts.push(`SELECT u.id AS user_id, 'ADMIN'::text AS group_type, NULL::uuid AS vendor_id, 1 AS prio FROM users u
        WHERE ${IS_ADMIN}${picked ? ` AND u.id = ANY(${p(g.ids)}::uuid[])` : ""}`);
    } else if (g.type === "VENDOR") {
      parts.push(`SELECT vm.user_id AS user_id, 'VENDOR'::text AS group_type, v.id AS vendor_id, 2 AS prio FROM vendors v JOIN vendor_members vm ON vm.vendor_id = v.id${g.includeStaff ? "" : " AND vm.role = 'OWNER'"}
        WHERE ${picked ? `v.id = ANY(${p(g.ids)}::uuid[])` : `v.status = ANY(${p(g.statuses)}::text[]) AND NOT v.is_test_vendor`}`);
    } else {
      parts.push(`SELECT u.id AS user_id, 'CUSTOMER'::text AS group_type, NULL::uuid AS vendor_id, 3 AS prio FROM users u
        WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id)${picked ? ` AND u.id = ANY(${p(g.ids)}::uuid[])` : ""}`);
    }
  }
  const promo = p(kind === "PROMOTIONAL");
  const sql = `resolved AS MATERIALIZED (
    SELECT DISTINCT ON (x.user_id) x.user_id, x.group_type, x.vendor_id, u.email, u.phone,
      CASE WHEN u.email IS NULL THEN 'NO_EMAIL' WHEN u.email_verified_at IS NULL THEN 'EMAIL_NOT_VERIFIED'
           WHEN ${promo}::boolean AND u.marketing_opt_out_at IS NOT NULL THEN 'OPTED_OUT' END AS email_skip,
      CASE WHEN u.phone IS NULL THEN 'NO_PHONE' WHEN u.phone !~ '^\\+233[235][0-9]{8}$' THEN 'INVALID_PHONE'
           WHEN u.phone_verified_at IS NULL AND NOT ${IS_ADMIN} THEN 'PHONE_NOT_VERIFIED'
           WHEN ${promo}::boolean AND u.marketing_opt_out_at IS NOT NULL THEN 'OPTED_OUT' END AS sms_skip,
      CASE WHEN ${promo}::boolean AND u.marketing_opt_out_at IS NOT NULL THEN 'OPTED_OUT' END AS push_skip
      ${opts.withDevices ? `, EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id AND ps.is_active AND (ps.expires_at IS NULL OR ps.expires_at > now())) AS has_device` : ""}
    FROM (${parts.join("\n      UNION ALL\n      ")}) x
    JOIN users u ON u.id = x.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
    ORDER BY x.user_id, x.prio, x.vendor_id
  )`;
  return { sql, params };
}

export interface ChannelPreview { people: number; skipped: Record<string, number> }
export interface AudiencePreview {
  people: number;
  byGroup: Record<GroupType, number>;
  channels: Record<Channel, ChannelPreview>;
  /** People with at least one phone/browser registered for push (the rest still get it in the app). */
  pushDevices: number;
}

const skipCols = (prefix: string, reasons: readonly string[]) => reasons.map((r) => `count(*) FILTER (WHERE ${prefix}_skip = '${r}')::int AS ${prefix}_${r.toLowerCase()}`).join(", ");
const pick = (row: Record<string, number>, prefix: string, reasons: readonly string[]) => Object.fromEntries(reasons.map((r) => [r, row[`${prefix}_${r.toLowerCase()}`]]).filter(([, n]) => (n as number) > 0)) as Record<string, number>;

/** Counts only: nothing is written. Same query the real send uses, so what the admin confirms is what is sent. */
export async function previewAudience(db: Db, groups: AudienceGroup[], kind: Kind): Promise<AudiencePreview> {
  const { sql, params } = resolvedCte(groups, kind, { withDevices: true });
  const r = rowsOf<Record<string, number>>(await db.query(
    `WITH ${sql}
     SELECT count(*)::int AS people,
            count(*) FILTER (WHERE group_type = 'ADMIN')::int AS g_admin, count(*) FILTER (WHERE group_type = 'VENDOR')::int AS g_vendor, count(*) FILTER (WHERE group_type = 'CUSTOMER')::int AS g_customer,
            count(*) FILTER (WHERE email_skip IS NULL)::int AS email_ok, count(*) FILTER (WHERE sms_skip IS NULL)::int AS sms_ok, count(*) FILTER (WHERE push_skip IS NULL)::int AS push_ok,
            count(*) FILTER (WHERE push_skip IS NULL AND has_device)::int AS push_devices,
            ${skipCols("email", EMAIL_SKIPS)}, ${skipCols("sms", SMS_SKIPS)}, ${skipCols("push", PUSH_SKIPS)}
       FROM resolved`, params))[0];
  return {
    people: r.people,
    byGroup: { ADMIN: r.g_admin, VENDOR: r.g_vendor, CUSTOMER: r.g_customer },
    channels: {
      EMAIL: { people: r.email_ok, skipped: pick(r, "email", EMAIL_SKIPS) },
      SMS: { people: r.sms_ok, skipped: pick(r, "sms", SMS_SKIPS) },
      PUSH: { people: r.push_ok, skipped: pick(r, "push", PUSH_SKIPS) },
    },
    pushDevices: r.push_devices,
  };
}

export interface SelectedProblem { type: GroupType; id: string; name: string | null; reason: string }

/** People or stores picked by hand who cannot be reached at all (gone, inactive, wrong kind), so the admin is told instead of left guessing. */
export async function selectedProblems(db: Db, groups: AudienceGroup[]): Promise<SelectedProblem[]> {
  const out: SelectedProblem[] = [];
  for (const g of groups) {
    if (g.mode !== "SELECTED" || !g.ids?.length) continue;
    if (g.type === "VENDOR") {
      const rows = rowsOf<{ id: string; name: string; reachable: number }>(await db.query(
        `SELECT v.id, v.name,
                (SELECT count(*)::int FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
                  WHERE vm.vendor_id = v.id${g.includeStaff ? "" : " AND vm.role = 'OWNER'"}) AS reachable
           FROM vendors v WHERE v.id = ANY($1::uuid[])`, [g.ids]));
      const found = new Map(rows.map((r) => [r.id, r]));
      for (const id of g.ids) {
        const r = found.get(id);
        if (!r) out.push({ type: g.type, id, name: null, reason: "Store not found" });
        else if (!r.reachable) out.push({ type: g.type, id, name: r.name, reason: g.includeStaff ? "No active account on this store" : "The store owner's account is not active" });
      }
      continue;
    }
    const rows = rowsOf<{ id: string; name: string; status: string; deleted: boolean; admin: boolean; vendor: boolean }>(await db.query(
      `SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.status, u.deleted_at IS NOT NULL AS deleted, ${IS_ADMIN} AS admin,
              EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id) AS vendor
         FROM users u WHERE u.id = ANY($1::uuid[])`, [g.ids]));
    const found = new Map(rows.map((r) => [r.id, r]));
    for (const id of g.ids) {
      const r = found.get(id);
      let reason: string | null = null;
      if (!r) reason = "Account not found";
      else if (r.deleted || r.status !== "ACTIVE") reason = "Account is not active";
      else if (g.type === "ADMIN" && !r.admin) reason = "Not an administrator";
      else if (g.type === "CUSTOMER" && r.admin) reason = "Is an administrator, not a customer";
      else if (g.type === "CUSTOMER" && r.vendor) reason = "Works for a store: choose them under Vendors";
      if (reason) out.push({ type: g.type, id, name: r?.name ?? null, reason });
    }
  }
  return out.slice(0, 200);
}

// ── search, for picking particular people ──
const likeEsc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
function phoneDigits(q: string): string | null {
  let d = q.replace(/\D/g, "");
  if (d.startsWith("233")) d = d.slice(3); else if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 3 ? d : null;
}

export interface AudienceHit {
  id: string; type: GroupType; name: string; detail: string | null;
  email: string | null; phone: string | null;
  /** Which channels could reach them right now (email/SMS need a confirmed contact). */
  reach: { email: boolean; sms: boolean };
  status?: string; isTest?: boolean; members?: number;
}

export async function searchAudience(type: GroupType, search: string | undefined, page: { page: number; limit: number; skip: number }) {
  const db = await getDataSource();
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const q = search?.trim();

  if (type === "VENDOR") {
    let where = "TRUE";
    if (q) {
      const like = p(`%${likeEsc(q)}%`);
      const d = phoneDigits(q);
      where = `(v.name ILIKE ${like} OR v.slug ILIKE ${like} OR v.owner_full_name ILIKE ${like}${d ? ` OR v.phone LIKE ${p(`%${d}%`)}` : ""})`;
    }
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM vendors v WHERE ${where}`, params))[0].n;
    const rows = rowsOf<Record<string, unknown>>(await db.query(
      `SELECT v.id, v.name, v.status, v.is_test_vendor, v.owner_full_name,
              (SELECT u.email FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL WHERE vm.vendor_id = v.id AND vm.role = 'OWNER' ORDER BY vm.created_at LIMIT 1) AS owner_email,
              (SELECT u.phone FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL WHERE vm.vendor_id = v.id AND vm.role = 'OWNER' ORDER BY vm.created_at LIMIT 1) AS owner_phone,
              EXISTS (SELECT 1 FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL WHERE vm.vendor_id = v.id AND vm.role = 'OWNER') AS can_email,
              EXISTS (SELECT 1 FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.phone ~ '^\\+233[235][0-9]{8}$' AND u.phone_verified_at IS NOT NULL WHERE vm.vendor_id = v.id AND vm.role = 'OWNER') AS can_sms,
              (SELECT count(*)::int FROM vendor_members vm JOIN users u ON u.id = vm.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL WHERE vm.vendor_id = v.id) AS members
         FROM vendors v WHERE ${where} ORDER BY v.name, v.id LIMIT ${p(page.limit)} OFFSET ${p(page.skip)}`, params));
    const items: AudienceHit[] = rows.map((r) => ({
      id: r.id as string, type, name: r.name as string, detail: `Owner: ${r.owner_full_name as string}`, status: r.status as string, isTest: r.is_test_vendor as boolean, members: r.members as number,
      email: maskEmail(r.owner_email as string | null), phone: maskPhone(r.owner_phone as string | null), reach: { email: !!r.can_email, sms: !!r.can_sms },
    }));
    return { items, meta: buildPaginationMeta(total, page.page, page.limit) };
  }

  let where = type === "ADMIN" ? IS_ADMIN : `NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM vendor_members vm WHERE vm.user_id = u.id)`;
  where += ` AND u.status = 'ACTIVE' AND u.deleted_at IS NULL`;
  if (q) {
    const like = p(`%${likeEsc(q)}%`);
    const d = phoneDigits(q);
    where += ` AND (u.first_name ILIKE ${like} OR u.last_name ILIKE ${like} OR (u.first_name || ' ' || u.last_name) ILIKE ${like} OR u.email ILIKE ${like}${d ? ` OR u.phone LIKE ${p(`%${d}%`)}` : ""})`;
  }
  const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM users u WHERE ${where}`, params))[0].n;
  const rows = rowsOf<Record<string, unknown>>(await db.query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone,
            (u.email IS NOT NULL AND u.email_verified_at IS NOT NULL) AS can_email,
            (u.phone ~ '^\\+233[235][0-9]{8}$' AND (u.phone_verified_at IS NOT NULL OR ${IS_ADMIN})) AS can_sms,
            (SELECT string_agg(r.name, ', ' ORDER BY r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
       FROM users u WHERE ${where} ORDER BY u.first_name, u.last_name, u.id LIMIT ${p(page.limit)} OFFSET ${p(page.skip)}`, params));
  const items: AudienceHit[] = rows.map((r) => ({
    id: r.id as string, type, name: `${r.first_name as string} ${r.last_name as string}`, detail: (r.roles as string | null) ?? null,
    email: maskEmail(r.email as string | null), phone: maskPhone(r.phone as string | null), reach: { email: !!r.can_email, sms: !!r.can_sms },
  }));
  return { items, meta: buildPaginationMeta(total, page.page, page.limit) };
}
