import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { orderFeeSummary } from "@/modules/payment/serviceFee";
import { extraDisplayName } from "@/modules/menu/extraName";
import { formatDailyNumber, ymd } from "./dailyNumber";

export type OrderStatus = "AWAITING_PAYMENT" | "AWAITING_ACCEPTANCE" | "ACCEPTED" | "PREPARING" | "READY" | "OUT_FOR_DELIVERY" | "DELIVERY_ATTEMPTED" | "COMPLETED" | "REJECTED" | "CANCELLED" | "EXPIRED";
export type EventActor = "CUSTOMER" | "VENDOR" | "ADMIN" | "SYSTEM" | "PAYER" | "RIDER";

export interface OrderRow {
  id: string; code: string; customer_user_id: string; vendor_id: string; vendor_name: string; payment_mode: "SELF" | "PAY_FOR_ME" | "COMMUNITY";
  status: OrderStatus; payment_status: string; fulfilment: "PICKUP" | "DELIVERY"; group_order_id?: string | null;
  delivery_zone_id: string | null; delivery_zone_name: string | null; delivery_town: string | null; delivery_area: string | null; delivery_landmark: string | null;
  delivery_directions: string | null; delivery_map_url: string | null; delivery_latitude: string | null; delivery_longitude: string | null;
  recipient_name: string; recipient_phone: string; customer_note: string | null;
  items_subtotal_pesewas: number; delivery_fee_pesewas: number; total_pesewas: number; commission_rate_bps: number; commission_pesewas: number;
  payment_expires_at: Date | null; accept_by: Date | null; paid_at: Date | null; accepted_at: Date | null; preparing_at: Date | null; ready_at: Date | null;
  dispatched_at: Date | null; completed_at: Date | null; rejected_at: Date | null; cancelled_at: Date | null; expired_at: Date | null;
  rejection_reason: string | null; rejection_kind: "VENDOR" | "TIMEOUT" | null; cancellation_reason: string | null; cancelled_by: string | null;
  cancellation_requested_at: Date | null; cancellation_request_reason: string | null;
  handover_code: string | null; handover_attempts: number; handover_verified_at: Date | null; handover_method: string | null;
  rider_name: string | null; rider_phone: string | null; rider_token_expires_at: Date | null;
  delivery_attempts: number; last_delivery_attempt_note: string | null; daily_number: number | null; daily_date: Date | string | null; row_version: number; created_at: Date; updated_at: Date;
}
interface ItemRow { id: string; order_id: string; meal_id: string; meal_name: string; image_key: string | null; unit_price_pesewas: number; extras_unit_pesewas: number; quantity: number; line_total_pesewas: number; deal_id?: string | null; regular_unit_pesewas?: number | null; for_name?: string | null; group_user_id?: string | null }
interface ItemExtraRow { order_item_id: string; extra_id: string; option_id: string | null; option_label: string | null; extra_name: string; unit_price_pesewas: number; quantity: number }
interface EventRow { event: string; actor: string; note: string | null; created_at: Date }

type Runner = EntityManager | Awaited<ReturnType<typeof getDataSource>>;

export const FINAL_STATUSES: OrderStatus[] = ["COMPLETED", "REJECTED", "CANCELLED", "EXPIRED"];
export const ACTIVE_PAID_STATUSES: OrderStatus[] = ["AWAITING_ACCEPTANCE", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"];

/** Allowed status changes. Anything else is refused, whoever asks (brief section 14: no updates that break the lifecycle). */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  AWAITING_PAYMENT: ["AWAITING_ACCEPTANCE", "CANCELLED", "EXPIRED"],
  AWAITING_ACCEPTANCE: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "READY", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERY_ATTEMPTED", "COMPLETED", "CANCELLED"],
  DELIVERY_ATTEMPTED: ["OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  COMPLETED: [], REJECTED: [], CANCELLED: [], EXPIRED: [],
};
const STAMP: Partial<Record<OrderStatus, string>> = {
  AWAITING_ACCEPTANCE: "paid_at", ACCEPTED: "accepted_at", PREPARING: "preparing_at", READY: "ready_at", OUT_FOR_DELIVERY: "dispatched_at",
  COMPLETED: "completed_at", REJECTED: "rejected_at", CANCELLED: "cancelled_at", EXPIRED: "expired_at",
};

export async function loadOrder(m: Runner, id: string, lock = false): Promise<OrderRow> {
  const o = rowsOf<OrderRow>(await m.query(`SELECT * FROM orders WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]))[0];
  if (!o) throw Errors.notFound("Order");
  return o;
}

export async function addEvent(m: EntityManager, orderId: string, event: string, actor: EventActor, actorUserId: string | null, note?: string | null) {
  await m.query(`INSERT INTO order_events (order_id, event, actor, actor_user_id, note) VALUES ($1,$2,$3,$4,$5)`, [orderId, event, actor, actorUserId, note?.slice(0, 500) ?? null]);
}

/**
 * Moves an order to a new status (the order row must be locked by the caller). Sets the matching timestamp, writes the timeline event,
 * bumps row_version. `extra` sets further columns in the same UPDATE.
 */
export async function transition(m: EntityManager, order: OrderRow, to: OrderStatus, actor: EventActor, actorUserId: string | null, note?: string | null, extra: Record<string, unknown> = {}): Promise<void> {
  if (!TRANSITIONS[order.status].includes(to)) {
    throw appError(ErrorCodes.ORDER_INVALID_STATUS, `This order is ${label(order.status)} and cannot be moved to ${label(to)}.`, 409, "order_invalid_status");
  }
  const sets = ["status = $2", "row_version = row_version + 1"];
  const args: unknown[] = [order.id, to];
  if (STAMP[to]) sets.push(`${STAMP[to]} = COALESCE(${STAMP[to]}, now())`);
  for (const [col, val] of Object.entries(extra)) { args.push(val); sets.push(`${col} = $${args.length}`); }
  await m.query(`UPDATE orders SET ${sets.join(", ")} WHERE id = $1`, args);
  await addEvent(m, order.id, to, actor, actorUserId, note);
  order.status = to;
}

export const label = (s: string) => s.toLowerCase().replace(/_/g, " ");

async function loadLines(m: Runner, orderIds: string[]) {
  const items = (await m.query(`SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY sort_order`, [orderIds])) as ItemRow[];
  const extras = items.length ? (await m.query(`SELECT * FROM order_item_extras WHERE order_item_id = ANY($1::uuid[])`, [items.map((i) => i.id)])) as ItemExtraRow[] : [];
  const byItem = new Map<string, ItemExtraRow[]>();
  for (const e of extras) byItem.set(e.order_item_id, [...(byItem.get(e.order_item_id) ?? []), e]);
  const byOrder = new Map<string, ReturnType<typeof lineDto>[]>();
  for (const i of items) byOrder.set(i.order_id, [...(byOrder.get(i.order_id) ?? []), lineDto(i, byItem.get(i.id) ?? [])]);
  return byOrder;
}
function lineDto(i: ItemRow, extras: ItemExtraRow[]) {
  return {
    mealId: i.meal_id, mealName: i.meal_name, forName: i.for_name ?? null, imageUrl: resolveImageUrl(i.image_key), unitPriceGhs: pesewasToGhs(i.unit_price_pesewas),
    extrasUnitGhs: pesewasToGhs(i.extras_unit_pesewas), quantity: i.quantity, lineTotalGhs: pesewasToGhs(i.line_total_pesewas),
    deal: i.regular_unit_pesewas ? { regularUnitPriceGhs: pesewasToGhs(i.regular_unit_pesewas) } : null,
    extras: extras.map((e) => ({ extraId: e.extra_id, optionId: e.option_id, optionLabel: e.option_label, name: e.extra_name, displayName: extraDisplayName(e.extra_name, e.option_label), unitPriceGhs: pesewasToGhs(e.unit_price_pesewas), quantity: e.quantity })),
  };
}

function baseDto(o: OrderRow, lines: ReturnType<typeof lineDto>[]) {
  return {
    id: o.id, code: o.code, orderNumber: o.daily_number === null || o.daily_number === undefined ? null : formatDailyNumber(o.daily_number),
    orderNumberDate: ymd(o.daily_date ?? null), status: o.status, paymentStatus: o.payment_status, paymentMode: o.payment_mode, fulfilment: o.fulfilment,
    vendor: { id: o.vendor_id, name: o.vendor_name },
    groupOrderId: o.group_order_id ?? null,
    items: lines,
    itemsSubtotalGhs: pesewasToGhs(o.items_subtotal_pesewas), deliveryFeeGhs: pesewasToGhs(o.delivery_fee_pesewas), totalGhs: pesewasToGhs(o.total_pesewas),
    delivery: o.fulfilment === "DELIVERY" ? {
      zone: o.delivery_zone_name, town: o.delivery_town, area: o.delivery_area, landmark: o.delivery_landmark, directions: o.delivery_directions, mapUrl: o.delivery_map_url,
      latitude: o.delivery_latitude === null ? null : Number(o.delivery_latitude), longitude: o.delivery_longitude === null ? null : Number(o.delivery_longitude),
      deliveryGuyName: o.rider_name, deliveryGuyPhone: o.rider_phone, attempts: o.delivery_attempts, lastAttemptNote: o.last_delivery_attempt_note,
    } : null,
    recipientName: o.recipient_name, recipientPhone: o.recipient_phone, customerNote: o.customer_note,
    paymentExpiresAt: o.status === "AWAITING_PAYMENT" ? o.payment_expires_at : null, acceptBy: o.status === "AWAITING_ACCEPTANCE" ? o.accept_by : null,
    timestamps: { createdAt: o.created_at, paidAt: o.paid_at, acceptedAt: o.accepted_at, preparingAt: o.preparing_at, readyAt: o.ready_at, dispatchedAt: o.dispatched_at,
      completedAt: o.completed_at, rejectedAt: o.rejected_at, cancelledAt: o.cancelled_at, expiredAt: o.expired_at },
    rejectionKind: o.rejection_kind ?? null, timedOut: o.rejection_kind === "TIMEOUT", statusLabel: o.rejection_kind === "TIMEOUT" ? "Time up" : null,
    rejectionReason: o.rejection_reason, cancellationReason: o.cancellation_reason, cancelledBy: o.cancelled_by,
    cancellationRequest: o.cancellation_requested_at ? { requestedAt: o.cancellation_requested_at, reason: o.cancellation_request_reason } : null,
    handoverVerifiedAt: o.handover_verified_at, rowVersion: o.row_version,
  };
}

/** The customer's view. Pickup orders have a 2-digit collection code, shown only to the customer while it is useful; delivery orders have none. */
export function customerOrderDto(o: OrderRow, lines: ReturnType<typeof lineDto>[], events: EventRow[] = []) {
  const showCode = o.fulfilment === "PICKUP" && o.payment_status === "PAID" && !FINAL_STATUSES.includes(o.status);
  return { ...baseDto(o, lines), handoverCode: showCode ? o.handover_code : null, timeline: events.map((e) => ({ event: e.event, actor: e.actor, note: e.note, at: e.created_at })) };
}

/** The vendor's view: never the code (the customer reads it out at handover); includes the internal commission so the vendor sees its earnings. */
export function vendorOrderDto(o: OrderRow, lines: ReturnType<typeof lineDto>[], events: EventRow[] = [], maxHandoverAttempts = 5) {
  return {
    ...baseDto(o, lines),
    commissionGhs: pesewasToGhs(o.commission_pesewas), vendorEarningsGhs: pesewasToGhs(o.total_pesewas - o.commission_pesewas),
    handoverLocked: o.handover_attempts >= maxHandoverAttempts && !o.handover_verified_at,
    timeline: events.map((e) => ({ event: e.event, actor: e.actor, note: e.note, at: e.created_at })),
  };
}

export async function orderDetail(m: Runner, o: OrderRow, view: "customer" | "vendor" | "admin") {
  const [lines, events] = await Promise.all([loadLines(m, [o.id]), m.query(`SELECT event, actor, note, created_at FROM order_events WHERE order_id = $1 ORDER BY created_at`, [o.id]) as Promise<EventRow[]>]);
  const l = lines.get(o.id) ?? [];
  // The customer and the platform see the service fee (when the customer pays the Paystack fee) and the total charged; vendors never do.
  if (view === "customer") return { ...customerOrderDto(o, l, events), ...(await orderFeeSummary(m, o)) };
  const v = vendorOrderDto(o, l, events, await PlatformSettingService.value("orders.handover_max_attempts"));
  if (view === "vendor") return v;
  return { ...v, ...(await orderFeeSummary(m, o)), customerUserId: o.customer_user_id, commissionRatePercent: o.commission_rate_bps / 100, handoverAttempts: o.handover_attempts, handoverMethod: o.handover_method };
}

export async function orderList(m: Runner, orders: OrderRow[], view: "customer" | "vendor") {
  const lines = await loadLines(m, orders.map((o) => o.id));
  const max = view === "vendor" ? await PlatformSettingService.value("orders.handover_max_attempts") : 5;
  return orders.map((o) => (view === "customer" ? customerOrderDto(o, lines.get(o.id) ?? []) : vendorOrderDto(o, lines.get(o.id) ?? [], [], max)));
}
