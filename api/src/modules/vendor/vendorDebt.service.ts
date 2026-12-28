import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { formatGhs, ghsToPesewas, pesewasToGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { adminIdsWith, dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { EmailService } from "@/lib/email/email.service";
import { Permission } from "@/lib/auth/permissions";
import { formatDay } from "@/lib/time/workingDays";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

type HoldReason = "LIMIT" | "OVERDUE";
interface DebtRow { id: string; name: string; debt_since: Date | null; debt_hold_at: Date | null; debt_hold_reason: HoldReason | null; debt_reminded_at: Date | null }

/** Ledger balance of what a vendor owes after refunds: refunds charged, minus taken back from payments, minus repaid by hand. */
const OWED_SQL = `SELECT COALESCE(sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END), 0)::text AS owed
                    FROM ledger_entries WHERE vendor_id = $1 AND entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED')`;
const REMIND_EVERY_DAYS = 3;
const DAY = 86_400_000;

async function owed(m: EntityManager, vendorId: string): Promise<number> {
  return Math.max(0, Number(rowsOf<{ owed: string }>(await m.query(OWED_SQL, [vendorId]))[0].owed));
}
async function owners(m: EntityManager, vendorId: string) {
  return rowsOf<{ user_id: string; phone: string | null; email: string | null }>(await m.query(
    `SELECT u.id AS user_id, u.phone, u.email FROM vendor_members vm JOIN users u ON u.id = vm.user_id
      WHERE vm.vendor_id = $1 AND vm.role = 'OWNER' AND u.status = 'ACTIVE' AND u.deleted_at IS NULL`, [vendorId]));
}
async function settings(m?: EntityManager) {
  return {
    limit: ghsToPesewas(await PlatformSettingService.value("vendor_debt.limit_ghs", m)),
    days: await PlatformSettingService.value("vendor_debt.repay_days", m),
    instructions: (await PlatformSettingService.value("vendor_debt.repay_instructions", m)) as string | null,
  };
}
const repayBy = (since: Date | null, days: number) => (since ? new Date(new Date(since).getTime() + days * DAY) : null);
const howToPay = (i: string | null) => (i ? ` To pay it back yourself: ${i}` : " Contact ChooLink support to pay it back.");

/**
 * Money a vendor owes ChooLink after refunds (their share of orders refunded after Paystack had paid them).
 *  - It is taken back automatically from the vendor's next payments (PaymentService adds it to ChooLink's part of the split).
 *  - The vendor is told every time it grows or shrinks, and reminded every few days while it is unpaid.
 *  - The store is HELD (no new orders; customers see "paused") while it owes at least vendor_debt.limit_ghs (LIMIT), or still owes
 *    vendor_debt.repay_days after it started owing (OVERDUE). The hold lifts automatically once the amount is cleared.
 * evaluate() is the single place that decides; it runs inside every transaction that changes the balance, and from the cron job
 * (an OVERDUE hold starts by the clock, not by an event).
 */
export const VendorDebtService = {
  owed,

  /** Re-decides debt_since and the hold for one vendor. Call inside the transaction that changed the ledger (serialised per vendor). */
  async evaluate(m: EntityManager, vendorId: string, why?: string) {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext('vendor-debt:' || $1))`, [vendorId]);
    const v = rowsOf<DebtRow>(await m.query(`SELECT id, name, debt_since, debt_hold_at, debt_hold_reason, debt_reminded_at FROM vendors WHERE id = $1`, [vendorId]))[0];
    if (!v) return null;
    const amount = await owed(m, vendorId);
    const s = await settings(m);
    const since = amount > 0 ? (v.debt_since ?? new Date()) : null;
    const due = repayBy(since, s.days);
    const reason: HoldReason | null = amount <= 0 ? null : s.limit > 0 && amount >= s.limit ? "LIMIT" : due && due <= new Date() ? "OVERDUE" : null;

    await m.query(`UPDATE vendors SET debt_since = $2, debt_hold_at = CASE WHEN $3::varchar IS NULL THEN NULL ELSE COALESCE(debt_hold_at, now()) END,
                     debt_hold_reason = $3::varchar, debt_reminded_at = CASE WHEN $2::timestamptz IS NULL THEN NULL ELSE debt_reminded_at END WHERE id = $1`,
      [vendorId, since, reason]);

    const ownerRows = await owners(m, vendorId);
    const ownerIds = ownerRows.map((o) => o.user_id);
    const phones = ownerRows.map((o) => o.phone).filter((p): p is string => !!p);
    if (reason && !v.debt_hold_at) {
      const text = reason === "LIMIT"
        ? `${v.name} owes ChooLink ${formatGhs(amount)} after refunds, which is at or above the ${formatGhs(s.limit)} limit, so the store has stopped taking new orders.`
        : `${v.name} still owes ChooLink ${formatGhs(amount)} after refunds, past the repayment date (${formatDay(due!)}), so the store has stopped taking new orders.`;
      await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerIds, title: "Your store is paused: money owed", body: `${text} It reopens as soon as it is repaid.${howToPay(s.instructions)}`,
        url: "/vendor/balance", dedupeKey: `debt-hold:${vendorId}:${Date.now() - (Date.now() % DAY)}`, push: { urgency: "high" },
        sms: phones.length ? { to: phones, body: `ChooLink: ${v.name} is paused, it owes ${formatGhs(amount)} after refunds. Repay it to reopen.${s.instructions ? ` ${s.instructions}`.slice(0, 120) : ""}` } : undefined });
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.PAYMENTS_MANAGE]), title: `${v.name} paused: owes ${formatGhs(amount)}`,
        body: `${text} Record a repayment when it arrives.`, url: `/admin/vendor-balances?vendorId=${vendorId}`, dedupeKey: `debt-hold-admin:${vendorId}:${Date.now() - (Date.now() % DAY)}`,
        data: { vendorId, needsAttention: true } });
      await writeAuditLog({ vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_DEBT_HOLD, entityType: "vendors", entityId: vendorId,
        summary: `Store held (${reason}): owes ${formatGhs(amount)}${why ? `; ${why}` : ""}`, newValues: { owed: amount, reason } }, m);
    } else if (!reason && v.debt_hold_at) {
      await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerIds, title: "Your store is taking orders again",
        body: amount > 0 ? `Thank you. ${v.name} now owes ${formatGhs(amount)}, below the limit, and is taking orders again.` : `Thank you. ${v.name} owes ChooLink nothing and is taking orders again.`,
        url: "/vendor/balance", dedupeKey: `debt-lift:${vendorId}:${Date.now()}`, sms: phones.length ? { to: phones, body: `ChooLink: thank you, ${v.name} is taking orders again.` } : undefined });
      await writeAuditLog({ vendorId, category: AuditCategory.VENDOR, action: AuditAction.VENDOR_DEBT_HOLD_LIFTED, entityType: "vendors", entityId: vendorId,
        summary: `Store hold lifted: owes ${formatGhs(amount)}${why ? `; ${why}` : ""}`, newValues: { owed: amount } }, m);
    }
    return { owed: amount, since, repayBy: due, holdReason: reason };
  },

  /** A refund just charged the vendor `charged` pesewas (inside RefundService.complete). Tells the owners and re-decides the hold. */
  async onRefundCharged(m: EntityManager, input: { vendorId: string; orderCode: string; refundId: string; charged: number }) {
    const st = await this.evaluate(m, input.vendorId, `refund for ${input.orderCode}`);
    if (!st || input.charged <= 0) return;
    const ownerRows = await owners(m, input.vendorId);
    const s = await settings(m);
    const by = st.repayBy ? formatDay(st.repayBy) : null;
    await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerRows.map((o) => o.user_id), title: `${formatGhs(input.charged)} will be taken from your next payments`,
      body: `Order ${input.orderCode} was refunded to the payer. ${formatGhs(input.charged)} of it could not be taken back by Paystack from your payouts, so it will be taken from your next ChooLink payments. You now owe ${formatGhs(st.owed)}${by ? `; if new orders have not cleared it by ${by}, please pay it back yourself.${howToPay(s.instructions)}` : "."}`,
      url: "/vendor/balance", dedupeKey: `debt-charged:${input.refundId}` });
  },

  /** Money was taken back from a payment or repaid by hand (inside that transaction). */
  async onReduced(m: EntityManager, vendorId: string, why: string) {
    return this.evaluate(m, vendorId, why);
  },

  /** For the vendor dashboard and GET /vendor/balance. */
  async status(vendorId: string) {
    const db = await getDataSource();
    const v = rowsOf<DebtRow>(await db.query(`SELECT id, name, debt_since, debt_hold_at, debt_hold_reason, debt_reminded_at FROM vendors WHERE id = $1`, [vendorId]))[0];
    const amount = await owed(db.manager, vendorId);
    const s = await settings();
    const history = rowsOf<{ entry_type: string; amount_pesewas: number; note: string | null; created_at: Date; order_code: string | null }>(await db.query(
      `SELECT l.entry_type, l.amount_pesewas, l.note, l.created_at, o.code AS order_code FROM ledger_entries l LEFT JOIN orders o ON o.id = l.order_id
        WHERE l.vendor_id = $1 AND l.entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED') ORDER BY l.created_at DESC LIMIT 50`, [vendorId]));
    const due = repayBy(v?.debt_since ?? null, s.days);
    return {
      owedGhs: pesewasToGhs(amount), owedSince: v?.debt_since ?? null, repayBy: amount > 0 ? due : null, overdue: amount > 0 && !!due && due <= new Date(),
      onHold: !!v?.debt_hold_at, holdReason: v?.debt_hold_reason ?? null, heldSince: v?.debt_hold_at ?? null,
      limitGhs: s.limit > 0 ? pesewasToGhs(s.limit) : null, repayDays: s.days, repayInstructions: s.instructions,
      history: history.map((h) => ({
        type: h.entry_type === "VENDOR_RECOVERY_DUE" ? "CHARGED" : h.entry_type === "RECOVERY_DEDUCTED" ? "TAKEN_FROM_PAYMENT" : h.entry_type === "VENDOR_RECOVERY_WAIVED" ? "WAIVED" : "REPAID",
        amountGhs: pesewasToGhs(h.amount_pesewas), orderCode: h.order_code, note: h.note, at: h.created_at,
      })),
    };
  },

  /** Administrator: vendors who owe, worst first. */
  async adminList(filter: { onHold?: boolean; overdue?: boolean; vendorId?: string } = {}) {
    const db = await getDataSource();
    const s = await settings();
    const rows = rowsOf<{ id: string; name: string; status: string; phone: string; owed: string; debt_since: Date | null; debt_hold_at: Date | null; debt_hold_reason: string | null;
      debt_reminded_at: Date | null; last_reduced_at: Date | null; owner_name: string | null; owner_phone: string | null }>(await db.query(
      `WITH bal AS (
         SELECT vendor_id, sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END) AS owed,
                max(created_at) FILTER (WHERE entry_type <> 'VENDOR_RECOVERY_DUE') AS last_reduced_at
           FROM ledger_entries WHERE entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED','VENDOR_RECOVERY_WAIVED') GROUP BY vendor_id)
       SELECT v.id, v.name, v.status, v.phone, bal.owed::text AS owed, v.debt_since, v.debt_hold_at, v.debt_hold_reason, v.debt_reminded_at, bal.last_reduced_at,
              (SELECT NULLIF(trim(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '') FROM vendor_members vm JOIN users u ON u.id = vm.user_id WHERE vm.vendor_id = v.id AND vm.role = 'OWNER' LIMIT 1) AS owner_name,
              (SELECT u.phone FROM vendor_members vm JOIN users u ON u.id = vm.user_id WHERE vm.vendor_id = v.id AND vm.role = 'OWNER' LIMIT 1) AS owner_phone
         FROM bal JOIN vendors v ON v.id = bal.vendor_id
        WHERE bal.owed > 0 AND ($1::uuid IS NULL OR v.id = $1::uuid) AND (NOT $2::boolean OR v.debt_hold_at IS NOT NULL)
          AND (NOT $3::boolean OR v.debt_since <= now() - make_interval(days => $4::int))
        ORDER BY (v.debt_hold_at IS NOT NULL) DESC, v.debt_since NULLS LAST, bal.owed DESC`,
      [filter.vendorId ?? null, !!filter.onHold, !!filter.overdue, s.days]));
    const total = rows.reduce((t, r) => t + Number(r.owed), 0);
    return {
      totalOwedGhs: pesewasToGhs(total), limitGhs: s.limit > 0 ? pesewasToGhs(s.limit) : null, repayDays: s.days,
      items: rows.map((r) => {
        const due = repayBy(r.debt_since, s.days);
        return { vendorId: r.id, vendorName: r.name, vendorStatus: r.status, vendorPhone: r.phone, ownerName: r.owner_name, ownerPhone: r.owner_phone,
          owedGhs: pesewasToGhs(Number(r.owed)), owedSince: r.debt_since, repayBy: due, overdue: !!due && due <= new Date(),
          onHold: !!r.debt_hold_at, holdReason: r.debt_hold_reason, heldSince: r.debt_hold_at, lastRemindedAt: r.debt_reminded_at, lastReducedAt: r.last_reduced_at };
      }),
    };
  },

  /**
   * Cron: (1) re-decide every vendor that owes (OVERDUE holds start by the clock, and a changed limit applies), (2) remind owners every
   * few days by in-app, push, SMS and e-mail, (3) e-mail administrators a digest of vendors on hold. Rows are claimed with SKIP LOCKED.
   */
  async runDue(): Promise<{ evaluated: number; reminded: number }> {
    const db = await getDataSource();
    const vendors = (await db.query(`SELECT id FROM vendors WHERE debt_since IS NOT NULL OR debt_hold_at IS NOT NULL ORDER BY debt_since NULLS LAST LIMIT 500`)) as { id: string }[];
    if (!vendors.length) return { evaluated: 0, reminded: 0 }; // nobody owes anything: no reminder can be due either (it needs debt_since), so nothing else to read or write
    const newlyHeld: string[] = [];
    for (const v of vendors) {
      try {
        await db.transaction(async (m) => {
          const before = rowsOf<{ h: Date | null }>(await m.query(`SELECT debt_hold_at AS h FROM vendors WHERE id = $1`, [v.id]))[0]?.h;
          const st = await this.evaluate(m, v.id, "daily check");
          if (st?.holdReason && !before) newlyHeld.push(v.id);
        });
      } catch (e) { console.error("vendor debt check failed", e instanceof Error ? e.message : e); }
    }
    dispatchAfterCommit();

    const s = await settings();
    const emails: { to: string; name: string; amount: number; by: Date | null; held: boolean }[] = [];
    let reminded = 0;
    await db.transaction(async (m) => {
      const due = rowsOf<{ id: string; name: string; debt_since: Date; debt_hold_at: Date | null }>(await m.query(
        `SELECT id, name, debt_since, debt_hold_at FROM vendors
          WHERE debt_since IS NOT NULL AND debt_since <= now() - interval '1 day'
            AND (debt_reminded_at IS NULL OR debt_reminded_at <= now() - make_interval(days => $1::int))
          ORDER BY debt_since LIMIT 100 FOR UPDATE SKIP LOCKED`, [REMIND_EVERY_DAYS]));
      for (const v of due) {
        const amount = await owed(m, v.id);
        if (amount <= 0) continue;
        const by = repayBy(v.debt_since, s.days);
        const late = !!by && by <= new Date();
        const ownerRows = await owners(m, v.id);
        const phones = ownerRows.map((o) => o.phone).filter((p): p is string => !!p);
        const body = late
          ? `${v.name} owes ChooLink ${formatGhs(amount)} after refunds, and the repayment date (${formatDay(by!)}) has passed.${v.debt_hold_at ? " Your store is paused until it is repaid." : ""}${howToPay(s.instructions)}`
          : `${v.name} owes ChooLink ${formatGhs(amount)} after refunds. It is taken from your next payments; if they have not cleared it by ${formatDay(by!)}, please pay it back yourself.${howToPay(s.instructions)}`;
        await notify(m, { type: NotificationType.VENDOR_DEBT_UPDATE, userIds: ownerRows.map((o) => o.user_id), title: late ? "Please repay what you owe ChooLink" : "Reminder: money owed to ChooLink", body,
          url: "/vendor/balance", dedupeKey: `debt-remind:${v.id}:${new Date().toISOString().slice(0, 10)}`, push: late ? { urgency: "high" } : undefined,
          sms: phones.length ? { to: phones, body: `ChooLink: ${v.name} owes ${formatGhs(amount)} after refunds${late ? ", repayment is overdue" : `, repay by ${formatDay(by!)} if orders do not clear it`}.` } : undefined });
        await m.query(`UPDATE vendors SET debt_reminded_at = now() WHERE id = $1`, [v.id]);
        reminded += 1;
        for (const o of ownerRows) if (o.email) emails.push({ to: o.email, name: v.name, amount, by, held: !!v.debt_hold_at });
      }
    });
    if (reminded) dispatchAfterCommit();
    for (const e of emails) {
      await EmailService.sendNotice(e.to, {
        subject: `${env.appName}: ${e.name} owes ${formatGhs(e.amount)} after refunds`, title: e.held ? "Your store is paused until you repay" : "Money owed to ChooLink",
        intro: `${e.name} owes ChooLink ${formatGhs(e.amount)}: your share of orders that were refunded to customers after it had been paid to you.${e.by ? ` Repayment date: ${formatDay(e.by)}.` : ""}${e.held ? " Your store is not taking new orders until it is repaid." : " It is taken automatically from your next payments."}${howToPay(s.instructions)}`,
        actionLabel: "See what you owe", actionUrl: `${env.frontendUrl}/vendor/balance`, footer: "This follows the ChooLink vendor refund policy you accepted.",
      });
    }

    if (newlyHeld.length) {
      const ids = await adminIdsWith(db.manager, [Permission.PAYMENTS_MANAGE]);
      const to = rowsOf<{ email: string }>(await db.query(`SELECT email FROM users WHERE id = ANY($1::uuid[]) AND email IS NOT NULL`, [ids])).map((r) => r.email);
      const names = rowsOf<{ name: string }>(await db.query(`SELECT name FROM vendors WHERE id = ANY($1::uuid[]) ORDER BY name`, [newlyHeld])).map((r) => r.name);
      for (const addr of [...new Set(to)]) {
        await EmailService.sendNotice(addr, {
          subject: `${env.appName}: ${names.length} store${names.length === 1 ? "" : "s"} paused for money owed`, title: "Stores paused for unpaid refunds",
          intro: `These stores stopped taking new orders because they owe ChooLink money after refunds: ${names.join(", ")}. Contact them, and record each repayment when it arrives; the store reopens by itself.`,
          actionLabel: "Open vendor balances", actionUrl: `${env.frontendUrl}/admin/vendor-balances?onHold=true`, footer: "You get this because you manage payments on ChooLink.",
        });
      }
    }
    return { evaluated: vendors.length, reminded };
  },
};
