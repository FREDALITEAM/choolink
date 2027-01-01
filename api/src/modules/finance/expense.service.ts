import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { Errors, appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { ghsToPesewas, pesewasToGhs, rowsOf, formatGhs } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { activeSuperAdmins, isSuperAdmin } from "@/lib/auth/superAdmins";
import { EmailService } from "@/lib/email/email.service";
import { notify, dispatchAfterCommit } from "@/lib/notifications/notify";
import { saveImage } from "@/lib/storage/imageUpload";
import { getStorageAdapter } from "@/lib/storage/getStorageAdapter";
import type { ImageCompressionOptions } from "@/lib/storage/createWithImages";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { env } from "@/config/env";

export const EXPENSE_CATEGORIES = ["HOSTING", "MESSAGING", "MARKETING", "SALARIES", "SOFTWARE", "LEGAL", "TAX", "EQUIPMENT", "OTHER"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const MAX_EXPENSE_PESEWAS = 100_000_000; // GH₵1,000,000: anything bigger is a typo or needs a conversation
const RECEIPT: ImageCompressionOptions = { maxWidth: 1800, maxHeight: 1800, format: "webp", quality: 82, minQuality: 60, targetBytes: 500 * 1024 };
const REMIND_DAYS_BEFORE = 3;

interface Row {
  id: string; created_by_user_id: string; kind: "EXPENSE" | "REVERSAL"; reverses_expense_id: string | null; amount_pesewas: string; category: ExpenseCategory; incurred_on: Date | string;
  description: string; supplier: string | null; receipt_key: string | null; status: string; expires_at: Date; decided_at: Date | null; decision_note: string | null; self_approved: boolean; created_at: Date;
  creator?: string; reversal_id?: string | null;
}

export interface ExpenseInput {
  amountPesewas: number; category: ExpenseCategory; incurredOn: string; description: string; supplier?: string; idempotencyKey: string;
  receipt?: { buffer: Buffer; originalName: string; mimeType: string };
}

const day = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const today = () => new Date().toISOString().slice(0, 10);

async function rules(m?: EntityManager) {
  const [mode, min, expiryDays, receiptAbove, trackingFrom] = await Promise.all([
    PlatformSettingService.value("expenses.approval_mode", m), PlatformSettingService.value("expenses.min_approvals", m), PlatformSettingService.value("expenses.expiry_days", m),
    PlatformSettingService.value("expenses.receipt_required_above_ghs", m), PlatformSettingService.value("finance.tracking_from", m),
  ]);
  return { mode: mode as "ALL" | "MIN", min: min as number, expiryDays: expiryDays as number, receiptAbovePesewas: ghsToPesewas(receiptAbove as number), trackingFrom: trackingFrom as string | null };
}

/** The super administrators who can decide this expense now: active, holding the role, and not the person who recorded it. */
async function approvers(m: Pick<EntityManager, "query">, creatorId: string) {
  return (await activeSuperAdmins(m)).filter((a) => a.id !== creatorId);
}
const neededFor = (r: { mode: "ALL" | "MIN"; min: number }, eligible: number) => (r.mode === "ALL" ? eligible : Math.min(r.min, eligible));

async function votesOf(m: Pick<EntityManager, "query">, ids: string[]) {
  if (!ids.length) return new Map<string, { userId: string; name: string; decision: string; note: string | null; at: Date }[]>();
  const rows = rowsOf<{ expense_id: string; user_id: string; name: string; decision: string; note: string | null; created_at: Date }>(await m.query(
    `SELECT v.expense_id, v.user_id, u.first_name || ' ' || u.last_name AS name, v.decision, v.note, v.created_at FROM expense_votes v JOIN users u ON u.id = v.user_id
      WHERE v.expense_id = ANY($1::uuid[]) ORDER BY v.created_at`, [ids]));
  const map = new Map<string, { userId: string; name: string; decision: string; note: string | null; at: Date }[]>();
  for (const r of rows) map.set(r.expense_id, [...(map.get(r.expense_id) ?? []), { userId: r.user_id, name: r.name, decision: r.decision, note: r.note, at: r.created_at }]);
  return map;
}

/**
 * Decides a PENDING expense from its votes. Only votes by people who are still active super administrators (and not the creator) count,
 * so removing a super administrator can never leave an expense stuck, and a demoted person's old vote stops counting.
 * One rejection from an eligible person rejects it. The caller holds a row lock on the expense.
 */
async function evaluate(m: EntityManager, e: Pick<Row, "id" | "created_by_user_id" | "kind" | "amount_pesewas">): Promise<"APPROVED" | "REJECTED" | null> {
  const [r, elig] = await Promise.all([rules(m), approvers(m, e.created_by_user_id)]);
  const ids = new Set(elig.map((a) => a.id));
  const votes = ((await votesOf(m, [e.id])).get(e.id) ?? []).filter((v) => ids.has(v.userId));
  if (votes.some((v) => v.decision === "REJECT")) return "REJECTED";
  const needed = neededFor(r, elig.length);
  if (needed > 0 && votes.filter((v) => v.decision === "APPROVE").length >= needed) return "APPROVED";
  return null;
}

async function setDecision(m: EntityManager, id: string, status: "APPROVED" | "REJECTED" | "EXPIRED" | "CANCELLED", note: string | null, selfApproved = false): Promise<boolean> {
  return rowsOf(await m.query(`UPDATE expenses SET status = $2, decided_at = now(), decision_note = $3, self_approved = $4, updated_at = now() WHERE id = $1 AND status = 'PENDING' RETURNING id`, [id, status, note, selfApproved])).length > 0;
}

const label = (e: Pick<Row, "kind" | "amount_pesewas" | "description">) => `${e.kind === "REVERSAL" ? "Reversal of " : ""}${formatGhs(Number(e.amount_pesewas))}: ${e.description}`.slice(0, 140);

async function tell(m: EntityManager, userIds: string[], e: Pick<Row, "id" | "kind" | "amount_pesewas" | "description">, title: string, body: string, tag: string) {
  if (!userIds.length) return;
  await notify(m, { type: "ADMIN_ALERT", userIds, title: title.slice(0, 120), body: `${body} (${label(e)})`.slice(0, 500), url: `/admin/expenses/${e.id}`,
    data: { kind: "expense", expenseId: e.id, event: tag }, dedupeKey: `expense:${e.id}:${tag}`, push: { urgency: "normal" } });
}

function toDto(e: Row, extra: Record<string, unknown> = {}) {
  return {
    id: e.id, kind: e.kind, reversesExpenseId: e.reverses_expense_id, amountGhs: pesewasToGhs(e.amount_pesewas), category: e.category, incurredOn: day(e.incurred_on), description: e.description,
    supplier: e.supplier, hasReceipt: !!e.receipt_key, status: e.status, createdBy: { id: e.created_by_user_id, name: e.creator ?? null }, createdAt: e.created_at, expiresAt: e.expires_at,
    decidedAt: e.decided_at, decisionNote: e.decision_note, selfApproved: e.self_approved, ...extra,
  };
}

export const ExpenseService = {
  async create(actor: Actor, input: ExpenseInput, meta: RequestMeta) {
    const db = await getDataSource();
    const existing = await findByKey(actor.userId, input.idempotencyKey);
    if (existing) return { ...(await ExpenseService.get(actor, existing)), replay: true };

    const r = await rules();
    if (input.incurredOn > today()) throw Errors.validation([{ field: "incurredOn", message: "The date cannot be in the future" }]);
    const floor = r.trackingFrom ?? "2020-01-01";
    if (input.incurredOn < floor) throw Errors.validation([{ field: "incurredOn", message: `The date cannot be before ${floor}${r.trackingFrom ? ", the day tracking started" : ""}` }]);
    if (input.amountPesewas <= 0 || input.amountPesewas > MAX_EXPENSE_PESEWAS) throw Errors.validation([{ field: "amountGhs", message: `The amount must be more than 0 and at most ${formatGhs(MAX_EXPENSE_PESEWAS)}` }]);
    if (!input.receipt && input.amountPesewas > r.receiptAbovePesewas) throw Errors.validation([{ field: "receipt", message: `A receipt photo is required for an expense above ${formatGhs(r.receiptAbovePesewas)}` }]);

    const insert = async (receiptKey: string | null) => db.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`expense-create:${actor.userId}`]);
      const same = rowsOf<{ id: string }>(await m.query(`SELECT id FROM expenses WHERE created_by_user_id = $1 AND idempotency_key = $2`, [actor.userId, input.idempotencyKey]))[0];
      if (same) return { id: same.id, replay: true };
      const row = rowsOf<Row>(await m.query(
        `INSERT INTO expenses (created_by_user_id, kind, amount_pesewas, category, incurred_on, description, supplier, receipt_key, expires_at, idempotency_key)
         VALUES ($1, 'EXPENSE', $2, $3, $4, $5, $6, $7, now() + ($8 || ' days')::interval, $9) RETURNING *`,
        [actor.userId, input.amountPesewas, input.category, input.incurredOn, input.description, input.supplier ?? null, receiptKey, String(r.expiryDays), input.idempotencyKey]))[0];
      await afterCreate(m, actor, row, meta);
      return { id: row.id, replay: false };
    });

    const out = input.receipt
      ? await saveImage({ file: input.receipt, folder: "receipts", compress: RECEIPT, persist: (key) => insert(key) })
      : await insert(null);
    if (!out.replay) await emailApprovers(out.id);
    dispatchAfterCommit();
    return { ...(await ExpenseService.get(actor, out.id)), replay: out.replay };
  },

  async reverse(actor: Actor, id: string, reason: string, idempotencyKey: string, meta: RequestMeta) {
    const db = await getDataSource();
    const existing = await findByKey(actor.userId, idempotencyKey);
    if (existing) return { ...(await ExpenseService.get(actor, existing)), replay: true };
    const r = await rules();
    const out = await db.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`expense-create:${actor.userId}`]);
      const same = rowsOf<{ id: string }>(await m.query(`SELECT id FROM expenses WHERE created_by_user_id = $1 AND idempotency_key = $2`, [actor.userId, idempotencyKey]))[0];
      if (same) return { id: same.id, replay: true };
      const orig = rowsOf<Row>(await m.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!orig) throw Errors.notFound("Expense");
      if (orig.kind !== "EXPENSE") throw Errors.invalidState("A reversal cannot be reversed. Record a new expense instead.");
      if (orig.status !== "APPROVED") throw Errors.invalidState("Only an approved expense can be reversed. Cancel it if it is still waiting.");
      const live = rowsOf(await m.query(`SELECT 1 FROM expenses WHERE reverses_expense_id = $1 AND status IN ('PENDING','APPROVED')`, [id]));
      if (live.length) throw appError(ErrorCodes.INVALID_STATE, "This expense already has a reversal (waiting or approved).", 409, "already_reversed");
      const row = rowsOf<Row>(await m.query(
        `INSERT INTO expenses (created_by_user_id, kind, reverses_expense_id, amount_pesewas, category, incurred_on, description, expires_at, idempotency_key)
         VALUES ($1, 'REVERSAL', $2, $3, $4, CURRENT_DATE, $5, now() + ($6 || ' days')::interval, $7) RETURNING *`,
        [actor.userId, id, orig.amount_pesewas, orig.category, `Reversal: ${reason}`.slice(0, 500), String(r.expiryDays), idempotencyKey]))[0];
      await afterCreate(m, actor, row, meta);
      return { id: row.id, replay: false };
    });
    if (!out.replay) await emailApprovers(out.id);
    dispatchAfterCommit();
    return { ...(await ExpenseService.get(actor, out.id)), replay: out.replay };
  },

  async vote(actor: Actor, id: string, decision: "APPROVE" | "REJECT", note: string | undefined, meta: RequestMeta) {
    if (!isSuperAdmin(actor)) throw Errors.forbidden("Only a super administrator can approve or reject an expense.");
    if (decision === "REJECT" && !note) throw Errors.validation([{ field: "note", message: "Say why you are rejecting it" }]);
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const e = rowsOf<Row>(await m.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!e) throw Errors.notFound("Expense");
      if (e.status !== "PENDING") throw Errors.invalidState(`This expense is already ${e.status.toLowerCase()}.`);
      if (e.created_by_user_id === actor.userId) throw Errors.forbidden("You cannot approve or reject an expense you recorded. The other super administrators decide it.");
      if (new Date(e.expires_at).getTime() <= Date.now()) throw Errors.invalidState("This expense expired before it was decided. Record it again.");
      if (rowsOf(await m.query(`SELECT 1 FROM expense_votes WHERE expense_id = $1 AND user_id = $2`, [id, actor.userId])).length) throw appError(ErrorCodes.INVALID_STATE, "You have already voted on this expense.", 409, "already_voted");
      await m.query(`INSERT INTO expense_votes (expense_id, user_id, decision, note) VALUES ($1, $2, $3, $4)`, [id, actor.userId, decision, note ?? null]);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PAYMENT, action: AuditAction.EXPENSE_VOTED, entityType: "expenses", entityId: id, summary: `${decision === "APPROVE" ? "Approved" : "Rejected"} ${label(e)}`, newValues: { decision, note: note ?? null }, meta }, m);
      const result = await evaluate(m, e);
      if (result && (await setDecision(m, id, result, result === "REJECTED" ? note ?? null : null))) {
        await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PAYMENT, action: result === "APPROVED" ? AuditAction.EXPENSE_APPROVED : AuditAction.EXPENSE_REJECTED, entityType: "expenses", entityId: id,
          summary: `${result === "APPROVED" ? "Approved" : "Rejected"}: ${label(e)}`, newValues: { status: result }, meta }, m);
        const all = (await activeSuperAdmins(m)).map((a) => a.id);
        const word = result === "APPROVED" ? "approved" : "rejected";
        await tell(m, [...new Set([e.created_by_user_id, ...all])].filter((u) => u !== actor.userId || u === e.created_by_user_id), e, `Expense ${word}`, `${actor.firstName} ${actor.lastName}'s vote made it ${word}${note ? `: ${note}` : "."}`, `decided`);
      } else {
        await tell(m, [e.created_by_user_id], e, "An expense you recorded got a vote", `${actor.firstName} ${actor.lastName} voted ${decision === "APPROVE" ? "to approve" : "to reject"} it.`, `vote:${actor.userId}`);
      }
    });
    dispatchAfterCommit();
    return ExpenseService.get(actor, id);
  },

  async cancel(actor: Actor, id: string, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const e = rowsOf<Row>(await m.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!e) throw Errors.notFound("Expense");
      if (e.created_by_user_id !== actor.userId && !isSuperAdmin(actor)) throw Errors.forbidden("Only the person who recorded it, or a super administrator, can cancel it.");
      if (e.status !== "PENDING") throw Errors.invalidState(`This expense is already ${e.status.toLowerCase()}, so it cannot be cancelled. Record a reversal if an approved expense was a mistake.`);
      await setDecision(m, id, "CANCELLED", null);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PAYMENT, action: AuditAction.EXPENSE_CANCELLED, entityType: "expenses", entityId: id, summary: `Cancelled: ${label(e)}`, meta }, m);
    });
    return ExpenseService.get(actor, id);
  },

  async list(actor: Actor, q: { page: number; limit: number; skip: number; status?: string; category?: string; kind?: string; from?: string; to?: string; mine?: boolean; awaitingMe?: boolean }) {
    const db = await getDataSource();
    const args: unknown[] = []; const where: string[] = [];
    const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
    if (q.status) add("e.status = ?", q.status.toUpperCase());
    if (q.category) add("e.category = ?", q.category.toUpperCase());
    if (q.kind) add("e.kind = ?", q.kind.toUpperCase());
    if (q.from) add("e.incurred_on >= ?", q.from);
    if (q.to) add("e.incurred_on <= ?", q.to);
    if (q.mine) add("e.created_by_user_id = ?", actor.userId);
    if (q.awaitingMe) { add("e.created_by_user_id <> ?", actor.userId); where.push(`e.status = 'PENDING'`); add("NOT EXISTS (SELECT 1 FROM expense_votes v WHERE v.expense_id = e.id AND v.user_id = ?)", actor.userId); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM expenses e ${w}`, args))[0].n;
    const rows = rowsOf<Row>(await db.query(
      `SELECT e.*, u.first_name || ' ' || u.last_name AS creator FROM expenses e JOIN users u ON u.id = e.created_by_user_id ${w}
        ORDER BY (e.status = 'PENDING') DESC, e.created_at DESC, e.id LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip]));
    const [r, votes, supers] = await Promise.all([rules(), votesOf(db, rows.map((x) => x.id)), activeSuperAdmins()]);
    const items = rows.map((e) => toDto(e, e.status === "PENDING" ? progress(e, votes.get(e.id) ?? [], supers, r, actor) : {}));
    return { items, meta: buildPaginationMeta(total, q.page, q.limit) };
  },

  async get(actor: Actor, id: string) {
    const db = await getDataSource();
    const e = rowsOf<Row>(await db.query(`SELECT e.*, u.first_name || ' ' || u.last_name AS creator FROM expenses e JOIN users u ON u.id = e.created_by_user_id WHERE e.id = $1`, [id]))[0];
    if (!e) throw Errors.notFound("Expense");
    const [r, votes, supers] = await Promise.all([rules(), votesOf(db, [id]), activeSuperAdmins()]);
    const vs = votes.get(id) ?? [];
    const rev = rowsOf<{ id: string; status: string }>(await db.query(`SELECT id, status FROM expenses WHERE reverses_expense_id = $1 AND status IN ('PENDING','APPROVED')`, [id]))[0];
    const original = e.reverses_expense_id ? rowsOf<{ description: string; amount_pesewas: string }>(await db.query(`SELECT description, amount_pesewas FROM expenses WHERE id = $1`, [e.reverses_expense_id]))[0] : null;
    const p = e.status === "PENDING" ? progress(e, vs, supers, r, actor) : {};
    return toDto(e, {
      ...p, votes: vs.map((v) => ({ name: v.name, decision: v.decision, note: v.note, at: v.at, isYou: v.userId === actor.userId })),
      reversal: rev ? { id: rev.id, status: rev.status } : null, reverses: original ? { id: e.reverses_expense_id, description: original.description, amountGhs: pesewasToGhs(original.amount_pesewas) } : null,
      receiptUrl: e.receipt_key ? `/admin/expenses/${e.id}/receipt` : null,
      canCancel: e.status === "PENDING" && (e.created_by_user_id === actor.userId || isSuperAdmin(actor)),
      canReverse: e.kind === "EXPENSE" && e.status === "APPROVED" && !rev,
    });
  },

  /** The receipt photo, streamed through the API (receipts are not public files). */
  async receipt(id: string): Promise<Response> {
    const db = await getDataSource();
    const e = rowsOf<{ receipt_key: string | null }>(await db.query(`SELECT receipt_key FROM expenses WHERE id = $1`, [id]))[0];
    if (!e) throw Errors.notFound("Expense");
    if (!e.receipt_key) throw Errors.notFound("Receipt");
    const f = await getStorageAdapter().download(e.receipt_key);
    return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  },

  /** Cron: remind people who have not voted, expire what nobody decided, and re-check pending expenses when the set of super administrators changed. */
  async maintain(): Promise<{ reminded: number; expired: number; decided: number }> {
    const db = await getDataSource();
    if (!rowsOf<{ busy: boolean }>(await db.query(`SELECT EXISTS (SELECT 1 FROM expenses WHERE status = 'PENDING') AS busy`))[0].busy) return { reminded: 0, expired: 0, decided: 0 };
    let reminded = 0, expired = 0, decided = 0;
    const due = rowsOf<Row>(await db.query(`SELECT * FROM expenses WHERE status = 'PENDING' ORDER BY created_at LIMIT 100`));
    for (const e of due) {
      await db.transaction(async (m) => {
        const cur = rowsOf<Row & { reminded_at: Date | null }>(await m.query(`SELECT * FROM expenses WHERE id = $1 AND status = 'PENDING' FOR UPDATE SKIP LOCKED`, [e.id]))[0];
        if (!cur) return;
        if (new Date(cur.expires_at).getTime() <= Date.now()) {
          if (await setDecision(m, cur.id, "EXPIRED", "Nobody decided it in time")) {
            expired += 1;
            await writeAuditLog({ actorUserId: null, category: AuditCategory.PAYMENT, action: AuditAction.EXPENSE_EXPIRED, entityType: "expenses", entityId: cur.id, summary: `Expired without a decision: ${label(cur)}` }, m);
            await tell(m, [cur.created_by_user_id], cur, "An expense expired", "Nobody decided it in time, so it does not count. Record it again if it is still needed.", "expired");
          }
          return;
        }
        const result = await evaluate(m, cur);
        if (result && (await setDecision(m, cur.id, result, result === "REJECTED" ? "A super administrator rejected it" : null))) {
          decided += 1;
          await writeAuditLog({ actorUserId: null, category: AuditCategory.PAYMENT, action: result === "APPROVED" ? AuditAction.EXPENSE_APPROVED : AuditAction.EXPENSE_REJECTED, entityType: "expenses", entityId: cur.id, summary: `${result === "APPROVED" ? "Approved" : "Rejected"} after the list of super administrators changed: ${label(cur)}` }, m);
          await tell(m, [cur.created_by_user_id], cur, `Expense ${result === "APPROVED" ? "approved" : "rejected"}`, "The decision is final.", "decided");
          return;
        }
        if (!cur.reminded_at && new Date(cur.expires_at).getTime() - Date.now() <= REMIND_DAYS_BEFORE * 86_400_000) {
          const voted = new Set((await votesOf(m, [cur.id])).get(cur.id)?.map((v) => v.userId) ?? []);
          const pending = (await approvers(m, cur.created_by_user_id)).filter((a) => !voted.has(a.id)).map((a) => a.id);
          await tell(m, pending, cur, "An expense is waiting for your vote", `It expires on ${new Date(cur.expires_at).toISOString().slice(0, 10)} if nobody decides.`, "reminder");
          await m.query(`UPDATE expenses SET reminded_at = now() WHERE id = $1`, [cur.id]);
          reminded += 1;
        }
      });
    }
    dispatchAfterCommit();
    return { reminded, expired, decided };
  },

  /** For the overview: what is waiting, and what waits for this person's vote. */
  async pendingStats(actorId: string) {
    const db = await getDataSource();
    const r = rowsOf<{ n: number; total: string; mine: number }>(await db.query(
      `SELECT count(*)::int AS n, COALESCE(sum(CASE WHEN kind = 'EXPENSE' THEN amount_pesewas ELSE -amount_pesewas END), 0)::text AS total,
              count(*) FILTER (WHERE created_by_user_id <> $1 AND NOT EXISTS (SELECT 1 FROM expense_votes v WHERE v.expense_id = expenses.id AND v.user_id = $1))::int AS mine
         FROM expenses WHERE status = 'PENDING'`, [actorId]))[0];
    return { count: r.n, totalPesewas: Number(r.total), awaitingMe: r.mine };
  },
};

function progress(e: Row, votes: { userId: string; name: string; decision: string }[], supers: { id: string }[], r: { mode: "ALL" | "MIN"; min: number }, actor: Actor) {
  const eligible = supers.filter((a) => a.id !== e.created_by_user_id);
  const ids = new Set(eligible.map((a) => a.id));
  const counted = votes.filter((v) => ids.has(v.userId));
  const needed = neededFor(r, eligible.length);
  const mine = votes.find((v) => v.userId === actor.userId);
  return {
    approvals: { received: counted.filter((v) => v.decision === "APPROVE").length, needed, eligible: eligible.length, waitingFor: eligible.filter((a) => !votes.some((v) => v.userId === a.id)).length },
    myVote: mine?.decision ?? null,
    canVote: isSuperAdmin(actor) && e.created_by_user_id !== actor.userId && !mine && new Date(e.expires_at).getTime() > Date.now(),
  };
}

async function findByKey(userId: string, key: string): Promise<string | null> {
  const db = await getDataSource();
  return rowsOf<{ id: string }>(await db.query(`SELECT id FROM expenses WHERE created_by_user_id = $1 AND idempotency_key = $2`, [userId, key]))[0]?.id ?? null;
}

/** Inside the creating transaction: audit, tell the approvers, and settle it at once when the creator is the only super administrator. */
async function afterCreate(m: EntityManager, actor: Actor, row: Row, meta: RequestMeta) {
  await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PAYMENT, action: row.kind === "REVERSAL" ? AuditAction.EXPENSE_REVERSAL : AuditAction.EXPENSE_RECORDED, entityType: "expenses", entityId: row.id,
    summary: `${row.kind === "REVERSAL" ? "Recorded a reversal" : "Recorded an expense"}: ${label(row)}`, newValues: { category: row.category, incurredOn: day(row.incurred_on), amountGhs: pesewasToGhs(row.amount_pesewas), receipt: !!row.receipt_key }, meta }, m);
  const elig = await approvers(m, actor.userId);
  if (!elig.length && isSuperAdmin(actor)) {
    // The only super administrator: nobody else exists to approve, so it counts at once (and says so on the record).
    await setDecision(m, row.id, "APPROVED", "Recorded by the only super administrator", true);
    await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.PAYMENT, action: AuditAction.EXPENSE_APPROVED, entityType: "expenses", entityId: row.id, summary: `Approved automatically (the only super administrator): ${label(row)}`, meta }, m);
    return;
  }
  await tell(m, elig.map((a) => a.id), row, "Expense waiting for your approval", `${actor.firstName} ${actor.lastName} recorded it.`, "pending");
}

async function emailApprovers(id: string) {
  try {
    const db = await getDataSource();
    const e = rowsOf<Row & { first_name: string; last_name: string }>(await db.query(`SELECT e.*, u.first_name, u.last_name FROM expenses e JOIN users u ON u.id = e.created_by_user_id WHERE e.id = $1 AND e.status = 'PENDING'`, [id]))[0];
    if (!e) return;
    for (const a of await approvers(db, e.created_by_user_id)) {
      await EmailService.sendNotice(a.email, { subject: `${env.appName}: expense waiting for your approval`, title: "An expense needs your vote",
        intro: `${e.first_name} ${e.last_name} recorded: ${label(e)} (${e.category}, dated ${day(e.incurred_on)}). It only counts once the super administrators approve it, and it expires on ${new Date(e.expires_at).toISOString().slice(0, 10)}.`,
        actionLabel: "Review and vote", actionUrl: `${env.frontendUrl}/admin/expenses/${e.id}`, footer: "You get this because you are a super administrator on ChooLink." });
    }
  } catch (err) { console.error("expense e-mail failed", err instanceof Error ? err.message : err); }
}
