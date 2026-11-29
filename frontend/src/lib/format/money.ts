const GHS_PATTERN = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/;

type Parts = { sign: string; whole: string; fraction: string };

function parse(value: string | null | undefined): Parts | null {
  const match = GHS_PATTERN.exec((value ?? "").trim());
  if (!match) return null;
  const whole = match[2].replace(/^0+(?=\d)/, "");
  const fraction = (match[3] ?? "").padEnd(2, "0");
  const isZero = whole === "0" && fraction === "00";
  return { sign: isZero ? "" : match[1], whole, fraction };
}

/** "45.00" -> "GH₵45.00", "1250" -> "GH₵1,250.00". String-based, so no floating point ever touches a price. */
export function formatGhs(value: string | null | undefined): string {
  const parts = parse(value);
  if (!parts) return "—";
  const grouped = parts.whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${parts.sign}GH₵${grouped}.${parts.fraction}`;
}

/** What to send to the API: "45" -> "45.00". Returns null when the text is not a GHS amount with at most 2 decimals. */
export function toMoneyString(value: string): string | null {
  const parts = parse(value);
  return parts ? `${parts.sign}${parts.whole}.${parts.fraction}` : null;
}

/** Whole pesewas, for comparing amounts the API sent (for example against a minimum). Never for displayed totals. */
export function ghsToPesewas(value: string): number | null {
  const parts = parse(value);
  if (!parts) return null;
  const pesewas = Number(parts.whole) * 100 + Number(parts.fraction);
  return parts.sign ? -pesewas : pesewas;
}

/** Whole pesewas as a GHS string: 1999 -> "19.99". */
export function pesewasToGhs(pesewas: number): string {
  const sign = pesewas < 0 ? "-" : "";
  const abs = Math.abs(Math.round(pesewas));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Sum of GHS strings, computed in whole pesewas. Only for display previews (for example a meal's live line total). */
export function addGhs(...amounts: string[]): string {
  return pesewasToGhs(amounts.reduce((sum, a) => sum + (ghsToPesewas(a) ?? 0), 0));
}

/** A GHS string times a whole number, computed in pesewas. */
export function mulGhs(amount: string, times: number): string {
  return pesewasToGhs((ghsToPesewas(amount) ?? 0) * times);
}
