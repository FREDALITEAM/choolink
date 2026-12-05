/**
 * Money helpers. Money is ALWAYS an integer number of pesewas (GHS x 100) inside the system; only the API edge converts to and from
 * GHS text ("12.50"). Never use floating-point GHS for arithmetic.
 */

/** "50", 50, "50.5" or "50.55" (GHS) -> pesewas. Throws on anything with more than 2 decimals. */
export function ghsToPesewas(value: string | number): number {
  const raw = typeof value === "number" ? String(value) : value.trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw)) throw new Error(`Invalid GHS amount "${value}"`);
  const [whole, frac = ""] = raw.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** pesewas -> "50.00" */
export function pesewasToGhs(p: number | string | null | undefined): string {
  const n = Number(p ?? 0);
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(Math.round(n));
  return `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

export const formatGhs = (p: number) => `GH₵${pesewasToGhs(p)}`;

/**
 * Commission on the food subtotal, in basis points (1000 = 10%), never below `minPesewas` and never above the subtotal.
 * Rounded half up to the pesewa.
 */
/** 10 (%) → 1000 basis points; 7.5 → 750. Accepts up to 2 decimals. */
export const percentToBps = (percent: number): number => Math.round(percent * 100);
/** 1000 basis points → 10 (%). */
export const bpsToPercent = (bps: number | null): number | null => (bps === null ? null : bps / 100);

/**
 * The fee passed on to the payer when "customer pays the Paystack fee" is on: `rateBps` (basis points, 195 = 1.95%) of `amountPesewas`,
 * rounded half up to the pesewa (Paystack cannot charge fractions of a pesewa). Integer maths only. 0 for a zero rate or amount.
 */
export function serviceFeeFor(amountPesewas: number, rateBps: number): number {
  if (!Number.isInteger(amountPesewas) || !Number.isInteger(rateBps) || amountPesewas <= 0 || rateBps <= 0) return 0;
  return Math.floor((amountPesewas * rateBps + 5_000) / 10_000);
}

export function commissionFor(itemsSubtotal: number, rateBps: number, minPesewas: number): number {
  if (itemsSubtotal <= 0) return 0;
  const raw = Math.round((itemsSubtotal * rateBps) / 10_000);
  return Math.min(itemsSubtotal, Math.max(raw, minPesewas));
}

/** Splits `part` of `whole` proportionally (used for partial refunds): round(value * part / whole). */
export function proportional(value: number, part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((value * part) / whole);
}

/** Rows from a raw query: UPDATE/DELETE ... RETURNING come back as [rows, affectedCount], SELECT/INSERT as rows. */
export function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res) && res.length === 2 && Array.isArray(res[0]) && typeof res[1] === "number") return res[0] as T[];
  return res as T[];
}

/** Affected-row count of an UPDATE/DELETE without RETURNING ([rows, count] from TypeORM's pg driver). */
export function affected(res: unknown): number {
  return Array.isArray(res) && typeof res[1] === "number" ? res[1] : 0;
}

/** bigint/numeric columns come back from pg as strings. */
export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
