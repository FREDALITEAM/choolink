import { ghsToPesewas, pesewasToGhs } from "@/lib/format/money";

/** Mirrors the API's percentage-deal preview: try 10-pesewa rounding, then exact pesewas. */
export function previewDealPrice(
  regularPriceGhs: string,
  percentOff: number,
  minPercent?: number,
  maxPercent?: number,
): string | null {
  const regular = ghsToPesewas(regularPriceGhs);
  if (
    regular === null ||
    regular <= 0 ||
    !Number.isInteger(percentOff) ||
    percentOff <= 0 ||
    percentOff >= 100
  ) {
    return null;
  }

  const raw = (regular * (100 - percentOff)) / 100;
  const candidates = [Math.round(raw / 10) * 10, Math.round(raw)];
  const hasRange = Number.isFinite(minPercent) && Number.isFinite(maxPercent);

  for (const candidate of candidates) {
    if (candidate <= 0 || candidate >= regular) continue;
    if (
      hasRange &&
      ((regular - candidate) * 100 < minPercent! * regular ||
        (regular - candidate) * 100 > maxPercent! * regular)
    ) {
      continue;
    }
    return pesewasToGhs(candidate);
  }

  return null;
}

export function localDateTimeValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
