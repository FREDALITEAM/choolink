// mirrors hoursDto() in vendor.service.ts. Days are 0 (Sunday) to 6, and times are UTC, which is Ghana time all year
// (see storeHours.ts in the backend).
export type HourRangeDto = { dayOfWeek: number; opensAt: string; closesAt: string };

export type NextOpening = { daysAhead: number; dayOfWeek: number; opensAt: string };

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** The next time the weekly hours open, or null when there are none. Display only: the API decides if an order can be placed. */
export function nextOpening(hours: readonly HourRangeDto[], now: Date): NextOpening | null {
  if (hours.length === 0) return null;
  const today = now.getUTCDay();
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  for (let daysAhead = 0; daysAhead <= 7; daysAhead++) {
    const dayOfWeek = (today + daysAhead) % 7;
    const starts = hours
      .filter((h) => h.dayOfWeek === dayOfWeek)
      .map((h) => h.opensAt)
      .sort()
      .filter((t) => daysAhead > 0 || toMinutes(t) > minutes);
    if (starts.length > 0) return { daysAhead, dayOfWeek, opensAt: starts[0] };
  }
  return null;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const dayName = (dayOfWeek: number) => DAY_NAMES[dayOfWeek] ?? "";

/** "8:00" from "08:00". */
export const shortTime = (time: string) => time.replace(/^0/, "");

/** "opens 8:00", "opens tomorrow 8:00" or "opens Mon 8:00". */
export function describeOpening(next: NextOpening): string {
  const time = shortTime(next.opensAt);
  if (next.daysAhead === 0) return `opens ${time}`;
  if (next.daysAhead === 1) return `opens tomorrow ${time}`;
  return `opens ${dayName(next.dayOfWeek)} ${time}`;
}
