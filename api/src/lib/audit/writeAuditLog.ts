import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import type { RequestMeta } from "@/lib/auth/actor";
import type { AuditActionName, AuditCategoryName } from "./auditActions";

export interface WriteAuditLogInput {
  /** Omit (or null) for SYSTEM actions such as background jobs and payment webhooks. */
  actorUserId?: string | null;
  /** Vendor the action concerns, when there is one (lets a vendor's history be filtered). */
  vendorId?: string | null;
  category: AuditCategoryName;
  action: AuditActionName;
  entityType?: string;
  entityId?: string;
  summary?: string;
  /** Changed fields only. Secrets are stripped automatically by redact(). */
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  meta?: Partial<RequestMeta>;
}

const SECRET_KEY = /pass(word)?|token|hash|secret|authorization|api[_-]?key|code$|ghana_?card|account_?number|_enc$/i;

/** Recursively removes secret-looking keys and truncates very long strings. */
export function redact<T>(value: T, depth = 0): T {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return (value.length > 500 ? value.slice(0, 500) + "…" : value) as T;
  if (typeof value !== "object" || depth > 4) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
  }
  return out as T;
}

/** Returns { old, next } containing only the keys whose value actually changed. */
export function diffFields<T extends object>(before: T, after: Partial<T>, keys: readonly (keyof T)[]) {
  const old: Record<string, unknown> = {};
  const next: Record<string, unknown> = {};
  for (const k of keys) {
    if (after[k] === undefined) continue;
    const b = before[k] instanceof Date ? (before[k] as Date).toISOString() : before[k];
    const a = after[k] instanceof Date ? (after[k] as Date).toISOString() : after[k];
    if (b !== a) { old[k as string] = b; next[k as string] = a; }
  }
  return { old, next, changed: Object.keys(next).length > 0 };
}

const INSERT = `INSERT INTO audit_logs (actor_type, actor_user_id, vendor_id, action_category, action, entity_type, entity_id, summary, old_values, new_values, ip_address, user_agent, request_id)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13)`;

function params(input: WriteAuditLogInput): unknown[] {
  return [
    input.actorUserId ? "USER" : "SYSTEM",
    input.actorUserId ?? null,
    input.vendorId ?? null,
    input.category,
    input.action,
    input.entityType ?? null,
    input.entityId ?? null,
    input.summary ? input.summary.slice(0, 500) : null,
    input.oldValues ? JSON.stringify(redact(input.oldValues)) : null,
    input.newValues ? JSON.stringify(redact(input.newValues)) : null,
    input.meta?.ip && input.meta.ip !== "unknown" ? input.meta.ip : null,
    input.meta?.userAgent ?? null,
    input.meta?.requestId ?? null,
  ];
}

/**
 * Writes one audit row. Pass `manager` to write INSIDE the business transaction so the audit entry commits or rolls back together with
 * the change it documents (a broken audit write then fails the request, by design). Without `manager` the write is best-effort.
 */
export async function writeAuditLog(input: WriteAuditLogInput, manager?: EntityManager): Promise<void> {
  if (manager) {
    await manager.query(INSERT, params(input));
    return;
  }
  try {
    const db = await getDataSource();
    await db.query(INSERT, params(input));
  } catch (err) {
    console.error("Failed to write audit log", { action: input.action, err: err instanceof Error ? err.message : err });
  }
}
