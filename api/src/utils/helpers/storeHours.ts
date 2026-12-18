/**
 * "Is the store open now?" Ghana is on UTC+0 all year (no daylight saving), so opening hours are compared with the UTC clock.
 * manual_status: AUTO follows the weekly hours, OPEN / CLOSED override them (a vendor closing early, or opening on a holiday).
 * A vendor with no hours at all is treated as open while on AUTO (new vendors are not hidden by a missing timetable).
 */
export interface HourRange { day_of_week: number; opens_at: string; closes_at: string }

export interface StoreState {
  isOpen: boolean;
  /** Open AND accepting orders: the only state in which an order can be paid. */
  canOrder: boolean;
  /** PAUSED covers both the vendor pausing and ChooLink holding the store for money owed (customers are not told which). */
  reason: "OPEN" | "CLOSED_BY_VENDOR" | "CLOSED_HOLIDAY" | "OUTSIDE_HOURS" | "PAUSED" | "NOT_VERIFIED";
  /** Set with CLOSED_HOLIDAY: the last closed day (YYYY-MM-DD) and the vendor's reason. */
  closedUntil?: string | null; closedReason?: string | null;
}

const toMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };

export function isWithinHours(hours: HourRange[], at = new Date()): boolean {
  if (hours.length === 0) return true;
  const day = at.getUTCDay();
  const minutes = at.getUTCHours() * 60 + at.getUTCMinutes();
  return hours.some((h) => Number(h.day_of_week) === day && minutes >= toMinutes(h.opens_at) && minutes < toMinutes(h.closes_at));
}

export function storeState(v: { status: string; manual_status: string; accepting_orders: boolean; debt_hold_at?: Date | null; closed_until?: string | null; closed_reason?: string | null }, hours: HourRange[], at = new Date()): StoreState {
  if (v.status !== "VERIFIED") return { isOpen: false, canOrder: false, reason: "NOT_VERIFIED" };
  // A closure (holiday / break) the vendor planned beats everything else, including a manual "open".
  if (v.closed_until) return { isOpen: false, canOrder: false, reason: "CLOSED_HOLIDAY", closedUntil: v.closed_until, closedReason: v.closed_reason ?? null };
  if (v.manual_status === "CLOSED") return { isOpen: false, canOrder: false, reason: "CLOSED_BY_VENDOR" };
  const open = v.manual_status === "OPEN" || isWithinHours(hours, at);
  if (!open) return { isOpen: false, canOrder: false, reason: "OUTSIDE_HOURS" };
  if (!v.accepting_orders || v.debt_hold_at) return { isOpen: true, canOrder: false, reason: "PAUSED" };
  return { isOpen: true, canOrder: true, reason: "OPEN" };
}

/** SQL fragment (for the marketplace feed) equivalent to storeState(...).canOrder for vendor alias `v`. */
export const SQL_CAN_ORDER = `(v.status = 'VERIFIED' AND v.manual_status <> 'CLOSED' AND v.accepting_orders AND v.debt_hold_at IS NULL AND vendor_closed_until(v.id) IS NULL AND (
  v.manual_status = 'OPEN'
  OR NOT EXISTS (SELECT 1 FROM vendor_hours h0 WHERE h0.vendor_id = v.id)
  OR EXISTS (SELECT 1 FROM vendor_hours h WHERE h.vendor_id = v.id AND h.day_of_week = EXTRACT(DOW FROM (now() AT TIME ZONE 'UTC'))::int
             AND (now() AT TIME ZONE 'UTC')::time >= h.opens_at AND (now() AT TIME ZONE 'UTC')::time < h.closes_at)))`;
