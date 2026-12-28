import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { formatGhs, rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { adminIdsWith, dispatchAfterCommit, notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import { Permission } from "@/lib/auth/permissions";
import { addWorkingDays } from "@/lib/time/workingDays";
import { PaystackClient, fetchRefund, listSettlementPayments, listSettlements, parseRefundDeduction } from "@/lib/paystack";
import type { SettlementRow } from "@/lib/paystack";
import { VendorDebtService } from "@/modules/vendor/vendorDebt.service";
import { decideRefundDebt, splitRefund } from "./refundDebt";

/**
 * Keeps a READ-ONLY copy of what Paystack says about payouts and refund deductions, so dashboards show real figures instead of guesses.
 * Nothing here moves money. Every step is independent: one failing never blocks the others, and a failure keeps the last good copy
 * (the dashboards show when it was last updated).
 */
const SETTLEMENT_LOOKBACK_DAYS = 60;
const MAX_LIST_PAGES = 10;
const PAYMENT_SYNCS_PER_RUN = 25;
const REFUND_CHECKS_PER_RUN = 50;
const MIN_MINUTES_BETWEEN_RUNS = 15;
/** A pending payout older than this many working days is "stuck" and an administrator is told. */
export const STUCK_AFTER_WORKING_DAYS = 3;

const client = () => new PaystackClient({ secretKey: env.paystackSecretKey!, baseUrl: env.paystackBaseUrl });
const SYNC_KEY = "settlements";

async function markState(ok: boolean, error?: string) {
  const db = await getDataSource();
  await db.query(
    `INSERT INTO paystack_sync_state (key, ok_at, error, error_at) VALUES ($1, CASE WHEN $2::boolean THEN now() END, CASE WHEN $2::boolean THEN NULL ELSE $3::varchar END, CASE WHEN $2::boolean THEN NULL ELSE now() END)
     ON CONFLICT (key) DO UPDATE SET ok_at = CASE WHEN $2::boolean THEN now() ELSE paystack_sync_state.ok_at END,
       error = CASE WHEN $2::boolean THEN NULL ELSE $3::varchar END, error_at = CASE WHEN $2::boolean THEN NULL ELSE now() END`, [SYNC_KEY, ok, (error ?? "").slice(0, 300)]);
}

/** When the copy was last refreshed successfully, and whether the latest attempt failed. */
export async function syncStatus(): Promise<{ updatedAt: Date | null; stale: boolean; lastError: string | null }> {
  const db = await getDataSource();
  const r = rowsOf<{ ok_at: Date | null; error: string | null }>(await db.query(`SELECT ok_at, error FROM paystack_sync_state WHERE key = $1`, [SYNC_KEY]))[0];
  const updatedAt = r?.ok_at ?? null;
  return { updatedAt, stale: !updatedAt || Date.now() - new Date(updatedAt).getTime() > 2 * 3_600_000 || !!r?.error, lastError: r?.error ?? null };
}

/** Step 1: copy the settlement list (main account and every subaccount). */
async function syncSettlementList(): Promise<{ upserted: number; dropped: number; unmatched: number }> {
  const db = await getDataSource();
  const c = client();
  const from = new Date(Date.now() - SETTLEMENT_LOOKBACK_DAYS * 86_400_000);
  const all: SettlementRow[] = [];
  let dropped = 0;
  for (let page = 1; page <= MAX_LIST_PAGES; page++) {
    const res = await listSettlements(c, { page, perPage: 100, from });
    all.push(...res.rows); dropped += res.dropped;
    if (page >= res.pageCount) break;
  }
  let unmatched = 0;
  for (const s of all) {
    const isMain = s.subaccountCode === null;
    let vendorId: string | null = null;
    if (!isMain) {
      vendorId = rowsOf<{ id: string }>(await db.query(`SELECT id FROM vendors WHERE paystack_subaccount_code = $1`, [s.subaccountCode]))[0]?.id ?? null;
      if (!vendorId && s.vendorIdHint && /^[0-9a-f-]{36}$/i.test(s.vendorIdHint)) vendorId = rowsOf<{ id: string }>(await db.query(`SELECT id FROM vendors WHERE id = $1`, [s.vendorIdHint]))[0]?.id ?? null;
      if (!vendorId) unmatched += 1;
    }
    await db.query(
      `INSERT INTO paystack_settlements (paystack_id, vendor_id, subaccount_code, is_main_account, subaccount_active, subaccount_verified, status, total_pesewas, deductions_pesewas,
          effective_pesewas, fees_pesewas, settlement_date, paystack_created_at, became_success_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::varchar,$8,$9,$10,$11,$12,$13, CASE WHEN $7::varchar = 'success' THEN now() END)
       ON CONFLICT (paystack_id) DO UPDATE SET vendor_id = COALESCE(EXCLUDED.vendor_id, paystack_settlements.vendor_id), subaccount_code = EXCLUDED.subaccount_code,
          is_main_account = EXCLUDED.is_main_account, subaccount_active = EXCLUDED.subaccount_active, subaccount_verified = EXCLUDED.subaccount_verified,
          total_pesewas = EXCLUDED.total_pesewas, deductions_pesewas = EXCLUDED.deductions_pesewas, effective_pesewas = EXCLUDED.effective_pesewas, fees_pesewas = EXCLUDED.fees_pesewas,
          settlement_date = EXCLUDED.settlement_date, paystack_created_at = EXCLUDED.paystack_created_at, last_synced_at = now(),
          became_success_at = CASE WHEN EXCLUDED.status = 'success' AND paystack_settlements.status <> 'success' THEN now() ELSE paystack_settlements.became_success_at END,
          status = EXCLUDED.status`,
      [s.id, vendorId, s.subaccountCode, isMain, s.subaccountActive, s.subaccountVerified, s.status, s.totalPesewas, s.deductionsPesewas, s.effectivePesewas, s.feesPesewas, s.settlementDate, s.createdAt]);
  }
  return { upserted: all.length, dropped, unmatched };
}

/**
 * Paystack's "transactions in this settlement" list comes back EMPTY for subaccount settlements (seen on real data: settlement 12841678,
 * paid out GH₵23.76, total 0 transactions, with and without the settlement filter). So the contents are worked out here instead, and
 * only when the numbers prove it: Paystack settles the sales of one day the next day, and a settlement's total_amount is the sum of the
 * vendor shares (amount minus Paystack's transaction charge) of those sales. The vendor's PAID payments of that day (or of every day
 * since that subaccount's previous settlement, for weekends and holidays) are accepted ONLY if their vendor shares add up to the
 * settlement total to the pesewa. Anything else maps nothing, so a payment is never wrongly linked to a payout.
 */
async function deriveContents(s: { paystack_id: string; subaccount_code: string | null; settlement_date: Date | null; paystack_created_at: Date | null; total_pesewas: string }): Promise<string[] | null> {
  if (!s.subaccount_code) return null;
  const db = await getDataSource();
  const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const DAY = 86_400_000;
  const anchors = [...new Map([s.settlement_date, s.paystack_created_at].filter((d): d is Date => !!d).map((d) => dayStart(new Date(d))).map((d) => [d.getTime(), d] as const)).values()];
  const windows: [Date, Date][] = [];
  for (const a of anchors) {
    windows.push([new Date(a.getTime() - DAY), a]);
    const prev = rowsOf<{ d: Date }>(await db.query(
      `SELECT COALESCE(settlement_date, paystack_created_at) AS d FROM paystack_settlements
        WHERE subaccount_code = $1 AND paystack_id <> $2 AND COALESCE(settlement_date, paystack_created_at) < $3 ORDER BY 1 DESC LIMIT 1`, [s.subaccount_code, s.paystack_id, a]))[0];
    if (prev) { const from = dayStart(new Date(prev.d)); if (from.getTime() < a.getTime() - DAY) windows.push([from, a]); }
  }
  const total = Number(s.total_pesewas);
  for (const [from, to] of windows) {
    const rows = rowsOf<{ reference: string; vendor_share_pesewas: number }>(await db.query(
      `SELECT reference, vendor_share_pesewas FROM payments WHERE subaccount_code = $1 AND status = 'PAID' AND paid_at >= $2 AND paid_at < $3 ORDER BY paid_at`, [s.subaccount_code, from, to]));
    if (rows.length && rows.reduce((t, r) => t + Number(r.vendor_share_pesewas), 0) === total) return rows.map((r) => r.reference);
  }
  return null;
}

/** Step 2: which payments are inside each vendor settlement (newest first, a few per run). */
async function syncSettlementContents(): Promise<{ synced: number; derived: number }> {
  const db = await getDataSource();
  const todo = rowsOf<{ paystack_id: string; total_pesewas: string; subaccount_code: string | null; settlement_date: Date | null; paystack_created_at: Date | null }>(await db.query(
    `SELECT paystack_id::text, total_pesewas::text, subaccount_code, settlement_date, paystack_created_at FROM paystack_settlements
      WHERE vendor_id IS NOT NULL AND payments_synced_at IS NULL AND status IN ('pending','success','processing')
      ORDER BY settlement_date DESC NULLS LAST LIMIT $1`, [PAYMENT_SYNCS_PER_RUN]));
  const c = client();
  let synced = 0, derived = 0;
  for (const t of todo) {
    try {
      let refs = await listSettlementPayments(c, Number(t.paystack_id));
      let fromNumbers = false;
      if (refs.length === 0 && Number(t.total_pesewas) > 0) {
        const guess = await deriveContents(t);
        if (!guess) {
          // Neither Paystack nor the numbers can say what is inside: try again next run, and stop trying after 14 days (nothing is linked, nobody is charged).
          const age = Date.now() - new Date(t.settlement_date ?? t.paystack_created_at ?? Date.now()).getTime();
          if (age > 14 * 86_400_000) await db.query(`UPDATE paystack_settlements SET payments_synced_at = now() WHERE paystack_id = $1`, [t.paystack_id]);
          else console.error("settlement contents unknown for", t.paystack_id);
          continue;
        }
        refs = guess; fromNumbers = true;
      }
      await db.transaction(async (m) => {
        for (const ref of refs) {
          await m.query(`INSERT INTO paystack_settlement_payments (settlement_id, reference, payment_id) VALUES ($1, $2::varchar, (SELECT id FROM payments WHERE reference = $2::varchar AND NOT is_duplicate LIMIT 1))
                           ON CONFLICT DO NOTHING`, [t.paystack_id, ref]);
        }
        await m.query(`UPDATE paystack_settlements SET payments_synced_at = now() WHERE paystack_id = $1`, [t.paystack_id]);
      });
      synced += 1; if (fromNumbers) derived += 1;
    } catch (e) { console.error("settlement contents sync failed", t.paystack_id, e instanceof Error ? e.message : e); }
  }
  return { synced, derived };
}

/**
 * Step 3: refunds whose debt could not be decided when they completed (Paystack had not reported its deduction yet).
 * When Paystack answers, the debt is decided with the SAME rule as at completion; only a not-yet-booked remainder is added.
 */
async function resolveUndecidedRefunds(): Promise<{ checked: number; resolved: number; stillUnknown: number }> {
  const db = await getDataSource();
  const rows = rowsOf<{ id: string; paystack_refund_id: string | null }>(await db.query(
    `SELECT id, paystack_refund_id::text FROM refunds WHERE debt_status = 'NEEDS_REVIEW' AND status = 'COMPLETED' ORDER BY completed_at LIMIT $1`, [REFUND_CHECKS_PER_RUN]));
  const c = client();
  let resolved = 0, stillUnknown = 0;
  for (const row of rows) {
    let d;
    try { d = row.paystack_refund_id ? parseRefundDeduction(await fetchRefund(c, row.paystack_refund_id)) : null; } catch { d = null; }
    const known = !!d && d.fullyDeducted !== null && (d.fullyDeducted === true || d.deductedPesewas !== null);
    if (!known) { stillUnknown += 1; await remindUndecided(row.id); continue; }
    try {
      await db.transaction(async (m) => {
        const r = rowsOf<{ id: string; amount_pesewas: number; payment_id: string; order_id: string; debt_status: string; debt_pesewas: number; fee_kept_pesewas: number }>(await m.query(`SELECT * FROM refunds WHERE id = $1 FOR UPDATE`, [row.id]))[0];
        if (!r || r.debt_status !== "NEEDS_REVIEW") return;
        const p = rowsOf<{ id: string; amount_pesewas: number; service_fee_pesewas: number; commission_pesewas: number; recovery_pesewas: number }>(await m.query(`SELECT * FROM payments WHERE id = $1`, [r.payment_id]))[0];
        const o = rowsOf<{ id: string; code: string; vendor_id: string }>(await m.query(`SELECT id, code, vendor_id FROM orders WHERE id = $1`, [r.order_id]))[0];
        const split = splitRefund(p, r.amount_pesewas, r.fee_kept_pesewas);
        const decision = decideRefundDebt(split, r.amount_pesewas, d!);
        const extra = Math.max(0, decision.debtNow - r.debt_pesewas);
        if (extra > 0) {
          await m.query(`INSERT INTO ledger_entries (entry_type, vendor_id, order_id, payment_id, refund_id, amount_pesewas, note) VALUES ('VENDOR_RECOVERY_DUE',$1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
            [o.vendor_id, o.id, p.id, r.id, extra, "Refund debt (decided later): Paystack could not take all of this refund back from payouts"]);
        }
        await m.query(`UPDATE refunds SET paystack_deducted_pesewas = $2, paystack_fully_deducted = $3, paystack_status = $4, paystack_checked_at = now(), debt_status = $5, debt_pesewas = $6, debt_note = $7 WHERE id = $1`,
          [r.id, d!.deductedPesewas, d!.fullyDeducted, d!.status, decision.status === "NEEDS_REVIEW" ? "NONE" : decision.status, Math.max(r.debt_pesewas, decision.debtNow), decision.note.slice(0, 300)]);
        await m.query(`UPDATE notifications SET read_at = now() WHERE type = 'ADMIN_ALERT' AND read_at IS NULL AND dedupe_key LIKE $1`, [`refund-review:${r.id}%`]);
        if (extra > 0) await VendorDebtService.onRefundCharged(m, { vendorId: o.vendor_id, orderCode: o.code, refundId: r.id, charged: extra });
        await writeAuditLog({ vendorId: o.vendor_id, category: AuditCategory.PAYMENT, action: AuditAction.REFUND_COMPLETED, entityType: "refunds", entityId: r.id,
          summary: `Debt for refund of ${o.code} decided from Paystack's figures: ${decision.note} (added ${formatGhs(extra)})` }, m);
      });
      resolved += 1;
    } catch (e) { console.error("refund debt resolve failed", row.id, e instanceof Error ? e.message : e); }
  }
  if (resolved || stillUnknown) dispatchAfterCommit();
  return { checked: rows.length, resolved, stillUnknown };
}

/**
 * Step 3b: Paystack's fee on a refund the VENDOR caused (refunds.vendor_fee_*). Paystack often takes it from the vendor's payout on its own, so the
 * vendor is charged only what Paystack did NOT already take. That is read from the vendor's settlement that holds the refunded payment, and only
 * when the refund was made before that settlement was created (so its deduction is inside it): deductions − the vendors' own refunded shares
 * = extra Paystack took; it is shared out over the vendor-fee refunds of that settlement in order. Anything that cannot be read that way is
 * NOT charged: it is marked REVIEW and an administrator is told once.
 */
async function resolveVendorRefundFees(): Promise<{ charged: number; borne: number; review: number }> {
  const db = await getDataSource();
  const open = rowsOf<{ id: string; payment_id: string; vendor_id: string; completed_at: Date }>(await db.query(
    `SELECT r.id, r.payment_id, o.vendor_id, r.completed_at FROM refunds r JOIN orders o ON o.id = r.order_id
      WHERE r.status = 'COMPLETED' AND r.vendor_fee_status = 'PENDING' AND r.vendor_fee_pesewas > 0 ORDER BY r.completed_at LIMIT 100`));
  const out = { charged: 0, borne: 0, review: 0 };
  for (const o of open) {
    try {
      await db.transaction(async (m) => {
        const mine = rowsOf<{ id: string; vendor_fee_status: string; vendor_fee_pesewas: number; debt_status: string | null; fully: boolean | null; order_code: string; amount_pesewas: number; fee_kept_pesewas: number; completed_at: Date }>(await m.query(
          `SELECT r.id, r.vendor_fee_status, r.vendor_fee_pesewas, r.debt_status, r.paystack_fully_deducted AS fully, o.code AS order_code, r.amount_pesewas, r.fee_kept_pesewas, r.completed_at
             FROM refunds r JOIN orders o ON o.id = r.order_id WHERE r.id = $1 FOR UPDATE OF r`, [o.id]))[0];
        if (!mine || mine.vendor_fee_status !== "PENDING") return;
        const set = async (status: string) => { await m.query(`UPDATE refunds SET vendor_fee_status = $2 WHERE id = $1`, [o.id, status]); };
        const s = rowsOf<{ paystack_id: string; deductions_pesewas: string; paystack_created_at: Date | null }>(await m.query(
          `SELECT s.paystack_id::text, s.deductions_pesewas::text, s.paystack_created_at FROM paystack_settlement_payments sp JOIN paystack_settlements s ON s.paystack_id = sp.settlement_id
            WHERE sp.payment_id = $1 AND s.vendor_id = $2 AND s.payments_synced_at IS NOT NULL ORDER BY s.paystack_created_at LIMIT 1`, [o.payment_id, o.vendor_id]))[0];
        const age = Date.now() - new Date(mine.completed_at).getTime();
        const giveUp = async (why: string) => {
          await set("REVIEW"); out.review += 1;
          await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.PAYMENTS_MANAGE]), title: `Refund of ${mine.order_code}: vendor's Paystack fee not decided`,
            body: `The vendor caused this refund, so they should bear Paystack's ${formatGhs(mine.vendor_fee_pesewas)} fee, but ${why} Nothing was charged. Check the Paystack dashboard.`,
            url: `/admin/refunds/${mine.id}`, dedupeKey: `refund-vendorfee:${mine.id}`, data: { refundId: mine.id, needsAttention: true } });
        };
        if (!s) { if (age > 5 * 86_400_000) await giveUp("it could not be matched to a Paystack payout."); return; }
        if (!s.paystack_created_at || new Date(mine.completed_at) >= new Date(s.paystack_created_at)) { await giveUp("this refund came after the payout that holds the payment was created, so Paystack's deduction cannot be read."); return; }
        if (mine.fully !== true) { if (age > 5 * 86_400_000) await giveUp("Paystack did not report this refund as fully deducted."); return; }
        // every refund of this settlement: vendors' refunded shares that Paystack took, and the vendor fees to share the extra over
        const all = rowsOf<{ id: string; amount_pesewas: number; fee_kept_pesewas: number; fully: boolean | null; vendor_fee_pesewas: number; vendor_fee_status: string | null;
          amount: number; service_fee_pesewas: number; commission_pesewas: number; recovery_pesewas: number }>(await m.query(
          `SELECT r.id, r.amount_pesewas, r.fee_kept_pesewas, r.paystack_fully_deducted AS fully, r.vendor_fee_pesewas, r.vendor_fee_status, p.amount_pesewas AS amount, p.service_fee_pesewas, p.commission_pesewas, p.recovery_pesewas
             FROM refunds r JOIN payments p ON p.id = r.payment_id JOIN paystack_settlement_payments sp ON sp.payment_id = r.payment_id AND sp.settlement_id = $1
            WHERE r.status = 'COMPLETED' ORDER BY r.completed_at, r.id`, [s.paystack_id]));
        if (all.some((r) => r.fully === null)) return; // some refund in this payout is not decided yet: wait
        const vendorParts = all.reduce((t, r) => t + (r.fully ? splitRefund({ amount_pesewas: r.amount, service_fee_pesewas: r.service_fee_pesewas, commission_pesewas: r.commission_pesewas, recovery_pesewas: r.recovery_pesewas }, r.amount_pesewas, r.fee_kept_pesewas).vendorPart : 0), 0);
        let extra = Math.max(0, Number(s.deductions_pesewas) - vendorParts);
        for (const r of all.filter((x) => x.vendor_fee_pesewas > 0)) {
          const borne = Math.min(r.vendor_fee_pesewas, extra);
          extra -= borne;
          if (r.id !== o.id) continue;
          const charge = r.vendor_fee_pesewas - borne;
          if (charge > 0) {
            await m.query(`INSERT INTO ledger_entries (entry_type, vendor_id, order_id, payment_id, refund_id, amount_pesewas, note)
                           SELECT 'VENDOR_RECOVERY_DUE', $1, rf.order_id, rf.payment_id, rf.id, $3, $4 FROM refunds rf WHERE rf.id = $2 ON CONFLICT DO NOTHING`,
              [o.vendor_id, o.id, charge, "Paystack fee on a refund the store caused (the part Paystack did not take from the payout)"]);
            await VendorDebtService.onRefundCharged(m, { vendorId: o.vendor_id, orderCode: mine.order_code, refundId: o.id, charged: charge });
            out.charged += 1;
          } else out.borne += 1;
          await m.query(`UPDATE refunds SET vendor_fee_status = $2 WHERE id = $1`, [o.id, charge > 0 ? "CHARGED" : "BORNE"]);
        }
      });
    } catch (e) { console.error("vendor refund fee decision failed", o.id, e instanceof Error ? e.message : e); }
  }
  if (out.charged || out.review) dispatchAfterCommit();
  return out;
}

/** A refund still undecided a day after it completed: remind administrators once a day. */
async function remindUndecided(refundId: string) {
  const db = await getDataSource();
  const r = rowsOf<{ code: string; amount_pesewas: number }>(await db.query(
    `SELECT o.code, rf.amount_pesewas FROM refunds rf JOIN orders o ON o.id = rf.order_id WHERE rf.id = $1 AND rf.completed_at <= now() - interval '1 day'`, [refundId]))[0];
  if (!r) return;
  await db.transaction(async (m) => {
    await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.PAYMENTS_MANAGE]), title: `Refund of ${r.code}: still no deduction figure from Paystack`,
      body: `Paystack has not reported how it took the ${formatGhs(r.amount_pesewas)} refund back from payouts for over a day. The vendor has not been charged. Check the Paystack dashboard; if the vendor should owe money, contact support.`,
      url: `/admin/refunds/${refundId}`, dedupeKey: `refund-review:${refundId}:${new Date().toISOString().slice(0, 10)}`, data: { refundId, needsAttention: true } });
  });
  dispatchAfterCommit();
}

/** Expected pay date of a pending settlement: its date, or the next working day (Paystack pays on working days). */
export function expectedPayoutDate(settlementDate: Date): Date {
  const d = new Date(Date.UTC(settlementDate.getUTCFullYear(), settlementDate.getUTCMonth(), settlementDate.getUTCDate()));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/** Step 4: payouts that are stuck, failed, or aimed at an inactive/unverified payout account. Test stores are ignored. One alert per settlement. */
async function alertBlockedPayouts(): Promise<{ alerted: number }> {
  const db = await getDataSource();
  const rows = rowsOf<{ paystack_id: string; vendor_id: string; vendor_name: string; status: string; effective_pesewas: string; settlement_date: Date | null; active: boolean | null; verified: boolean | null }>(await db.query(
    `SELECT s.paystack_id::text, s.vendor_id, v.name AS vendor_name, s.status, s.effective_pesewas::text, s.settlement_date, s.subaccount_active AS active, s.subaccount_verified AS verified
       FROM paystack_settlements s JOIN vendors v ON v.id = s.vendor_id
      WHERE s.status IN ('pending','failed') AND NOT v.is_test_vendor AND s.blocked_alerted_at IS NULL AND s.effective_pesewas > 0`));
  let alerted = 0;
  for (const s of rows) {
    const date = s.settlement_date ? new Date(s.settlement_date) : null;
    const stuck = s.status === "pending" && !!date && addWorkingDays(date, STUCK_AFTER_WORKING_DAYS) < new Date();
    const badAccount = s.status === "pending" && (s.active === false || s.verified === false) && !!date && Date.now() - date.getTime() > 86_400_000;
    if (s.status !== "failed" && !stuck && !badAccount) continue;
    const why = s.status === "failed" ? "Paystack reports the payout as FAILED" : badAccount ? "the payout account is not active or not verified on Paystack" : `it has been pending for more than ${STUCK_AFTER_WORKING_DAYS} working days`;
    await db.transaction(async (m) => {
      const claimed = rowsOf<{ paystack_id: string }>(await m.query(`UPDATE paystack_settlements SET blocked_alerted_at = now() WHERE paystack_id = $1 AND blocked_alerted_at IS NULL RETURNING paystack_id`, [s.paystack_id]));
      if (!claimed.length) return;
      await notify(m, { type: NotificationType.ADMIN_ALERT, userIds: await adminIdsWith(m, [Permission.PAYMENTS_MANAGE]), title: `Payout blocked: ${s.vendor_name} (${formatGhs(Number(s.effective_pesewas))})`,
        body: `Settlement ${s.paystack_id}: ${why}. Check the Paystack dashboard. If this is a test store, mark it as a test store to stop these alerts.`,
        url: `/admin/vendors/${s.vendor_id}`, dedupeKey: `payout-blocked:${s.paystack_id}`, data: { vendorId: s.vendor_id, settlementId: s.paystack_id, needsAttention: true } });
    });
    alerted += 1;
  }
  if (alerted) dispatchAfterCommit();
  return { alerted };
}

export const PaystackSyncService = {
  /** One full pass. Throttled: does nothing if a pass succeeded in the last MIN_MINUTES_BETWEEN_RUNS (the cron tick calls this often). */
  async run(opts: { force?: boolean } = {}): Promise<Record<string, unknown>> {
    if (!env.paystackSecretKey) return { skipped: "Paystack is not configured" };
    const db = await getDataSource();
    if (!opts.force) {
      const recent = rowsOf<{ recent: boolean }>(await db.query(
        `SELECT COALESCE((ok_at > now() - make_interval(mins => $2) AND error IS NULL) OR error_at > now() - interval '5 minutes', false) AS recent FROM paystack_sync_state WHERE key = $1`, [SYNC_KEY, MIN_MINUTES_BETWEEN_RUNS]))[0];
      if (recent?.recent) return { skipped: "synced recently" };
    }
    const out: Record<string, unknown> = {};
    let listOk = true;
    try { out.settlements = await syncSettlementList(); }
    catch (e) { listOk = false; const msg = e instanceof Error ? e.message : "failed"; out.settlements = { error: msg }; await markState(false, msg); }
    if (listOk) {
      try { out.contents = await syncSettlementContents(); } catch (e) { out.contents = { error: e instanceof Error ? e.message : "failed" }; }
      try { out.blocked = await alertBlockedPayouts(); } catch (e) { out.blocked = { error: e instanceof Error ? e.message : "failed" }; }
      await markState(true);
    }
    try { out.vendorFees = await resolveVendorRefundFees(); } catch (e) { out.vendorFees = { error: e instanceof Error ? e.message : "failed" }; }
    try { out.refunds = await resolveUndecidedRefunds(); } catch (e) { out.refunds = { error: e instanceof Error ? e.message : "failed" }; }
    return out;
  },
};
