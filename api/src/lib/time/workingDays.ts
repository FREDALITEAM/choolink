/**
 * Working days for promises made to people ("refunded within 3 working days"). Ghana runs on UTC all year, so UTC weekdays are local
 * weekdays. Saturdays and Sundays are skipped; public holidays are not (the promise errs on the early side, and the team is reminded
 * a day before the date).
 */
const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** The end of the n-th working day after `from` (a refund created on Friday with n = 3 is due by the end of Wednesday). */
export function addWorkingDays(from: Date, n: number): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  let left = Math.max(0, Math.floor(n));
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isWeekend(d)) left -= 1;
  }
  while (isWeekend(d)) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(23, 59, 59, 0);
  return d;
}

/** "Wednesday 2 December" for messages. */
export function formatDay(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** "3 working days" / "1 working day". */
export const workingDaysLabel = (n: number) => `${n} working day${n === 1 ? "" : "s"}`;
