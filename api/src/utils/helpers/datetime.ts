/** Formats an instant in a given IANA time zone, e.g. "02 Nov 2026, 08:12". Falls back to UTC on a bad zone. */
export function formatDateTime(date: Date, timeZone = "Africa/Accra"): string {
  return format(date, timeZone, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function format(date: Date, timeZone: string, opts: Intl.DateTimeFormatOptions): string {
  const base: Intl.DateTimeFormatOptions = { ...opts, hour12: false };
  try {
    return new Intl.DateTimeFormat("en-GB", { ...base, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { ...base, timeZone: "UTC" }).format(date) + " UTC";
  }
}

export const addMinutes = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60_000);