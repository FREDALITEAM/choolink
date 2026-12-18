import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import type { Actor } from "@/lib/auth/actor";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { decryptField, encryptField, fieldCryptoReady } from "@/lib/security/fieldCrypto";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { storeState } from "@/utils/helpers/storeHours";
import { loadHours } from "@/modules/vendor/vendor.service";
import { PaymentService } from "@/modules/payment/payment.service";
import { orderFeeSummary } from "@/modules/payment/serviceFee";

interface RequestRow {
  id: string; order_id: string; requester_user_id: string; token_enc: string; status: "OPEN" | "PAID" | "EXPIRED" | "CANCELLED"; requester_display_name: string;
  message: string | null; expires_at: Date; open_count: number; paid_at: Date | null; payer_name: string | null; created_at: Date;
}

export const payLinkUrl = (token: string) => `${env.frontendUrl}/pay/${token}`;
const TOKEN_RE = /^[A-Za-z0-9_-]{30,60}$/;
const invalid = () => appError(ErrorCodes.PAYMENT_REQUEST_INVALID, "This payment link is not valid. Ask the person who sent it for a new one.", 404, "payment_request_invalid");

/**
 * Pay for Me (Tua Ma Me): the customer orders and shares a private link; whoever opens it can pay, without an account.
 * The link carries a 256-bit random token (only its hash finds the request; an encrypted copy lets the requester see the link again).
 * The payer sees a FIXED snapshot of the order and cannot change anything. The payer never becomes the owner of the order.
 */
export const PayForMeService = {
  async createFor(m: EntityManager, actor: Actor, orderId: string, expiresAt: Date, input: { displayName?: string | null; message?: string | null }) {
    if (!fieldCryptoReady()) throw Errors.misconfigured("DATA_ENCRYPTION_KEY is not set, so Pay for Me links cannot be created. Run `npm run keys:data`.");
    const token = randomToken(32);
    const displayName = input.displayName || actor.firstName;
    await m.query(
      `INSERT INTO payment_requests (order_id, requester_user_id, token_hash, token_enc, requester_display_name, message, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [orderId, actor.userId, sha256Hex(token), encryptField(token), displayName, input.message ?? null, expiresAt]);
    return { url: payLinkUrl(token), token, expiresAt, status: "OPEN", shareText: `${displayName} is asking you to pay for a meal on ChooLink (Tua Ma Me!). Pay securely here: ${payLinkUrl(token)}` };
  },

  /** The requester's own view of their link (to share it again). */
  async forOrder(orderId: string) {
    const db = await getDataSource();
    const r = rowsOf<RequestRow>(await db.query(`SELECT * FROM payment_requests WHERE order_id = $1`, [orderId]))[0];
    if (!r) return null;
    const token = r.status === "OPEN" && fieldCryptoReady() ? decryptField(r.token_enc) : null;
    return { status: r.status, url: token ? payLinkUrl(token) : null, expiresAt: r.expires_at, openCount: r.open_count, paidAt: r.paid_at, payerName: r.payer_name, message: r.message };
  },

  /** What the payer sees: the exact meal, vendor, extras, quantity, costs and pickup/delivery area. Never the requester's phone or address. */
  async publicView(token: string) {
    if (!TOKEN_RE.test(token)) throw invalid();
    const db = await getDataSource();
    const r = rowsOf<RequestRow & { o_status: string; vendor_id: string; vendor_name: string; fulfilment: string; delivery_zone_name: string | null; delivery_area: string | null;
      items_subtotal_pesewas: number; delivery_fee_pesewas: number; total_pesewas: number; code: string; v_status: string; manual_status: string; accepting_orders: boolean; debt_hold_at: Date | null; closed_until: string | null; v_logo: string | null; v_area: string; v_town: string }>(await db.query(
      `SELECT pr.*, o.status AS o_status, o.vendor_id, o.vendor_name, o.fulfilment, o.delivery_zone_name, o.delivery_area, o.items_subtotal_pesewas, o.delivery_fee_pesewas,
              o.total_pesewas, o.code, v.status AS v_status, v.manual_status, v.accepting_orders, v.debt_hold_at, vendor_closed_until(v.id) AS closed_until, v.logo_key AS v_logo, v.area AS v_area, v.town AS v_town
         FROM payment_requests pr JOIN orders o ON o.id = pr.order_id JOIN vendors v ON v.id = o.vendor_id WHERE pr.token_hash = $1`, [sha256Hex(token)]))[0];
    if (!r) throw invalid();
    void db.query(`UPDATE payment_requests SET open_count = open_count + 1 WHERE id = $1`, [r.id]).catch(() => undefined);
    const items = (await db.query(
      `SELECT oi.id, oi.meal_name, oi.image_key, oi.unit_price_pesewas, oi.extras_unit_pesewas, oi.quantity, oi.line_total_pesewas,
              COALESCE((SELECT json_agg(json_build_object('name', e.extra_name, 'optionLabel', e.option_label, 'displayName', CASE WHEN e.option_label IS NULL THEN e.extra_name ELSE e.extra_name || ' (' || e.option_label || ')' END, 'quantity', e.quantity, 'unitPriceGhs', to_char(e.unit_price_pesewas / 100.0, 'FM999999990.00')))
                          FROM order_item_extras e WHERE e.order_item_id = oi.id), '[]'::json) AS extras
         FROM order_items oi WHERE oi.order_id = $1 ORDER BY oi.sort_order`, [r.order_id])) as { meal_name: string; image_key: string | null; unit_price_pesewas: number; quantity: number; line_total_pesewas: number; extras: unknown[] }[];

    const expired = new Date(r.expires_at) <= new Date();
    const state = storeState({ status: r.v_status, manual_status: r.manual_status, accepting_orders: r.accepting_orders, debt_hold_at: r.debt_hold_at, closed_until: r.closed_until }, await loadHours(db, r.vendor_id));
    let payable = r.status === "OPEN" && !expired && r.o_status === "AWAITING_PAYMENT" && state.canOrder;
    const reason = r.status === "PAID" ? "ALREADY_PAID" : r.status === "CANCELLED" || r.o_status === "CANCELLED" ? "CANCELLED" : expired || r.status === "EXPIRED" ? "EXPIRED" : !state.canOrder ? "VENDOR_UNAVAILABLE" : null;
    if (reason) payable = false;
    return {
      status: r.status, payable, notPayableReason: reason, expiresAt: r.expires_at,
      requester: { displayName: r.requester_display_name, message: r.message },
      order: {
        code: r.code, fulfilment: r.fulfilment, deliveryArea: r.fulfilment === "DELIVERY" ? (r.delivery_area ?? r.delivery_zone_name) : null,
        items: items.map((i) => ({ mealName: i.meal_name, imageUrl: resolveImageUrl(i.image_key), unitPriceGhs: pesewasToGhs(i.unit_price_pesewas), quantity: i.quantity, lineTotalGhs: pesewasToGhs(i.line_total_pesewas), extras: i.extras })),
        itemsSubtotalGhs: pesewasToGhs(r.items_subtotal_pesewas), deliveryFeeGhs: pesewasToGhs(r.delivery_fee_pesewas), totalGhs: pesewasToGhs(r.total_pesewas),
        // What the payer is charged in total: the order total plus the service fee when the customer-pays-the-Paystack-fee setting is on.
        ...(await orderFeeSummary(db, { id: r.order_id, total_pesewas: r.total_pesewas, status: r.o_status })),
      },
      vendor: { name: r.vendor_name, logoUrl: resolveImageUrl(r.v_logo), area: r.v_area, town: r.v_town, isOpen: state.isOpen },
      paidAt: r.paid_at,
    };
  },

  /** Starts the payment for the payer. Account optional; email/phone optional (a phone lets ChooLink tell the payer about a refund). */
  async pay(token: string, payer: { name: string | null; email: string | null; phone: string | null }, actor: Actor | null) {
    if (!TOKEN_RE.test(token)) throw invalid();
    const db = await getDataSource();
    const r = rowsOf<RequestRow>(await db.query(`SELECT * FROM payment_requests WHERE token_hash = $1`, [sha256Hex(token)]))[0];
    if (!r) throw invalid();
    if (r.status === "PAID") throw appError(ErrorCodes.PAYMENT_REQUEST_PAID, "This meal has already been paid for. Thank you!", 409, "payment_request_paid");
    if (r.status !== "OPEN" || new Date(r.expires_at) <= new Date()) throw appError(ErrorCodes.PAYMENT_REQUEST_EXPIRED, "This payment link has expired. Ask for a new one.", 410, "payment_request_expired");
    if (actor?.userId === r.requester_user_id) throw Errors.invalidState("This is your own request: pay it from your order page instead.");
    return PaymentService.start(r.order_id, {
      kind: "PAY_FOR_ME", userId: actor?.userId ?? null, name: payer.name ?? (actor ? `${actor.firstName} ${actor.lastName}` : null),
      email: payer.email ?? actor?.email ?? null, phone: payer.phone ?? actor?.phone ?? null,
    }, { paymentRequestId: r.id });
  },
};
