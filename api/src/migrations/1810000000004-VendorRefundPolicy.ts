import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Vendor refund policy, versioned, with a record of who accepted which version.
 *  - policy_documents: every published version of a policy (kind VENDOR_REFUND_POLICY for now). The highest version is current.
 *    Published versions are never edited; a change is a new version (an administrator publishes it).
 *  - policy_acceptances: one row per vendor and version: who ticked the box, when, from which IP and browser. Kept as evidence.
 *  - vendors.refund_policy_version / refund_policy_accepted_at: the latest version this vendor accepted (fast checks, no join).
 * Applying to sell requires accepting the current version; an administrator cannot approve a vendor that never accepted one.
 * Version 1 is published here. Have it checked by a lawyer before launch and publish the reviewed text as version 2 if it changes.
 */
const V1_TITLE = "ChooLink Vendor Refund Policy";
const V1_SUMMARY = "When a paid order does not go ahead (you reject it, do not accept it in time, or cancel it) the payer gets all their money back, and your share of it is taken back from your next payments.";
const V1_BODY = `# ChooLink Vendor Refund Policy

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
- What you owe is taken back automatically from your next ChooLink payments until it is cleared. You can also pay it back to ChooLink directly; we record it when we receive it.
- ChooLink does not keep commission on refunded amounts, and ChooLink pays the payment processing fees.
- You can see what you owe in your dashboard at any time.

## 5. Your responsibilities
- Accept only orders you can prepare, and keep your menu, sold-out items and opening hours up to date.
- Pause new orders when you are too busy instead of letting orders time out.
- Prepare orders as described, hand them over to the right person and keep the customer informed.
- Do not ask customers to pay or be refunded outside ChooLink for ChooLink orders.

## 6. Repeated problems
Frequent rejections, time-outs, cancellations or justified complaints may lead to warnings or suspension of your store.

## 7. Questions and disputes
If you disagree with a refund, contact ChooLink support within 7 days of it, with the order code. We will review it and tell you the outcome.

## 8. Changes to this policy
ChooLink may update this policy. We will tell you in the app, and you will be asked to accept the new version. Refunds are handled under the version in force when the order was placed.
`;

export class VendorRefundPolicy1810000000004 implements MigrationInterface {
  name = "VendorRefundPolicy1810000000004";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE policy_documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind varchar(40) NOT NULL,
        version int NOT NULL,
        title varchar(150) NOT NULL,
        summary varchar(500) NOT NULL,
        body text NOT NULL,
        published_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        published_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_policy_documents_kind_version" UNIQUE (kind, version),
        CONSTRAINT "CHK_policy_documents_kind" CHECK (kind IN ('VENDOR_REFUND_POLICY')),
        CONSTRAINT "CHK_policy_documents_version" CHECK (version > 0)
      )`);
    await q.query(`CREATE TABLE policy_acceptances (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        policy_document_id uuid NOT NULL REFERENCES policy_documents(id) ON DELETE RESTRICT,
        vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        accepted_at timestamptz NOT NULL DEFAULT now(),
        ip varchar(64),
        user_agent varchar(300),
        CONSTRAINT "UQ_policy_acceptances_vendor_document" UNIQUE (vendor_id, policy_document_id)
      )`);
    await q.query(`CREATE INDEX "IDX_policy_acceptances_vendor" ON policy_acceptances (vendor_id, accepted_at DESC)`);
    // Published text is evidence of what vendors agreed to: it can never be changed or removed.
    await q.query(`CREATE FUNCTION policy_documents_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Published policy versions cannot be changed or deleted; publish a new version instead'; END $$`);
    await q.query(`CREATE TRIGGER "TRG_policy_documents_immutable" BEFORE UPDATE OR DELETE ON policy_documents FOR EACH ROW EXECUTE FUNCTION policy_documents_immutable()`);
    await q.query(`ALTER TABLE vendors ADD COLUMN refund_policy_version int, ADD COLUMN refund_policy_accepted_at timestamptz`);
    await q.query(`INSERT INTO policy_documents (kind, version, title, summary, body) VALUES ('VENDOR_REFUND_POLICY', 1, $1, $2, $3)`, [V1_TITLE, V1_SUMMARY, V1_BODY]);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE vendors DROP COLUMN refund_policy_accepted_at, DROP COLUMN refund_policy_version`);
    await q.query(`DROP TABLE policy_acceptances`);
    await q.query(`DROP TRIGGER "TRG_policy_documents_immutable" ON policy_documents`);
    await q.query(`DROP TABLE policy_documents`);
    await q.query(`DROP FUNCTION policy_documents_immutable()`);
  }
}
