import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Money vendors owe after refunds is now chased, not just recorded.
 *  - vendors.debt_since: when the vendor started owing (null when nothing is owed). The repayment period runs from here.
 *  - vendors.debt_hold_at / debt_hold_reason: the store is held (cannot take new orders) because it owes at least
 *    vendor_debt.limit_ghs (LIMIT) or still owes after vendor_debt.repay_days (OVERDUE). Lifted automatically once repaid.
 *  - vendors.debt_reminded_at: last reminder sent to the vendor (every few days while owing).
 * Also publishes version 2 of the vendor refund policy, which adds the repayment rules (section 5). Vendors are asked to accept it in
 * their dashboard; applications need the current version.
 */
const V2_TITLE = "ChooLink Vendor Refund Policy";
const V2_SUMMARY = "Refunds of orders that do not go ahead are taken back from your next payments. If they are not cleared in time, or you owe more than the limit, you repay ChooLink directly and your store pauses until you do.";
const V2_BODY = `# ChooLink Vendor Refund Policy

This policy explains when the people who pay for orders on ChooLink are refunded and what that means for you as a vendor. You must accept it to sell on ChooLink.

## 1. When the payer is refunded in full
The person who paid gets the whole amount back when:
- you reject a paid order;
- you do not accept a paid order within the time shown in your dashboard (it is then rejected automatically);
- you cancel an order after accepting it (for example, you ran out of an item);
- the customer asks to cancel and you approve it;
- the customer cancels before you accept;
- the customer paid twice for the same order (the extra payment is refunded).

## 2. Refunds decided by ChooLink
ChooLink may cancel an order and refund it in full or in part, after looking at what happened, for example when the food was not handed over or delivered, items were missing or wrong, or the food was unsafe. We may ask you for your side, photos or other evidence first.
Once an order is completed (handed over or delivered), it is not refunded automatically; any complaint is reviewed by ChooLink.

## 3. How refunds are paid
Refunds go back to the account or Mobile Money wallet the payer used, through Paystack. The ChooLink team reviews each refund and sends it within the number of working days shown to the payer. Never refund a ChooLink order yourself in cash or by Mobile Money: the payer would be refunded twice. Contact ChooLink instead.

## 4. What a refund costs you
- Your share of an order is paid to your payout account by Paystack. When an order is refunded after your share was paid to you, that share becomes an amount you owe ChooLink.
- What you owe is taken back automatically from your next ChooLink payments until it is cleared. ChooLink tells you each time, and your dashboard always shows what you owe and the date it must be repaid by.
- ChooLink does not keep commission on refunded amounts, and ChooLink pays the payment processing fees.

## 5. Repaying what you owe
- If new orders have not cleared what you owe within the repayment period shown in your dashboard (7 days unless ChooLink tells you otherwise), you must pay it back to ChooLink directly, using the payment details shown in your dashboard. ChooLink records it when it is received.
- Your store stops taking new orders while you owe more than the limit shown in your dashboard, or while an amount is still unpaid after the repayment period. It starts taking orders again as soon as the amount is repaid. Orders you already accepted are not affected.
- An amount you owe remains owed if you stop selling on ChooLink. ChooLink may recover it by other lawful means.

## 6. Your responsibilities
- Accept only orders you can prepare, and keep your menu, sold-out items and opening hours up to date.
- Pause new orders when you are too busy instead of letting orders time out.
- Prepare orders as described, hand them over to the right person and keep the customer informed.
- Do not ask customers to pay or be refunded outside ChooLink for ChooLink orders.

## 7. Repeated problems
Frequent rejections, time-outs, cancellations or justified complaints may lead to warnings or suspension of your store.

## 8. Questions and disputes
If you disagree with a refund, contact ChooLink support within 7 days of it, with the order code. We will review it and tell you the outcome.

## 9. Changes to this policy
ChooLink may update this policy. We will tell you in the app, and you will be asked to accept the new version. Refunds are handled under the version in force when the order was placed.
`;

export class VendorDebtControls1810000000005 implements MigrationInterface {
  name = "VendorDebtControls1810000000005";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE vendors
      ADD COLUMN debt_since timestamptz,
      ADD COLUMN debt_hold_at timestamptz,
      ADD COLUMN debt_hold_reason varchar(10),
      ADD COLUMN debt_reminded_at timestamptz,
      ADD CONSTRAINT "CHK_vendors_debt_hold" CHECK ((debt_hold_at IS NULL AND debt_hold_reason IS NULL) OR (debt_hold_at IS NOT NULL AND debt_hold_reason IS NOT NULL AND debt_hold_reason IN ('LIMIT','OVERDUE')))`);
    // Vendors who already owe start their repayment period now (no store is held by this migration; the next cron run decides).
    await q.query(`UPDATE vendors v SET debt_since = now() WHERE (
        SELECT COALESCE(sum(CASE WHEN entry_type = 'VENDOR_RECOVERY_DUE' THEN amount_pesewas ELSE -amount_pesewas END), 0)
          FROM ledger_entries l WHERE l.vendor_id = v.id AND l.entry_type IN ('VENDOR_RECOVERY_DUE','RECOVERY_DEDUCTED','VENDOR_RECOVERY_SETTLED')) > 0`);
    await q.query(`CREATE INDEX "IDX_vendors_debt" ON vendors (debt_since) WHERE debt_since IS NOT NULL`);
    await q.query(`INSERT INTO policy_documents (kind, version, title, summary, body)
      SELECT 'VENDOR_REFUND_POLICY', COALESCE(max(version), 0) + 1, $1, $2, $3 FROM policy_documents WHERE kind = 'VENDOR_REFUND_POLICY'
      HAVING NOT EXISTS (SELECT 1 FROM policy_documents WHERE kind = 'VENDOR_REFUND_POLICY' AND body = $3)`, [V2_TITLE, V2_SUMMARY, V2_BODY]);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Published policy versions are permanent (trigger); the version added here stays. Only the columns are removed.
    await q.query(`DROP INDEX IF EXISTS "IDX_vendors_debt"`);
    await q.query(`ALTER TABLE vendors DROP CONSTRAINT "CHK_vendors_debt_hold", DROP COLUMN debt_reminded_at, DROP COLUMN debt_hold_reason, DROP COLUMN debt_hold_at, DROP COLUMN debt_since`);
  }
}
