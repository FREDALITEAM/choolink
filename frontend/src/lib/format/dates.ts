const TIME_ZONE = "Africa/Accra";
const LOCALE = "en-GH";

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const longDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});
const timeOnly = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});
const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "always" });

function toDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | Date): string {
  const date = toDate(value);
  return date ? dateTime.format(date) : "";
}

export function formatDate(value: string | Date): string {
  const date = toDate(value);
  return date ? dateOnly.format(date) : "";
}

export function formatLongDate(value: string | Date): string {
  const date = toDate(value);
  return date ? longDate.format(date) : "";
}

export function formatTime(value: string | Date): string {
  const date = toDate(value);
  return date ? timeOnly.format(date) : "";
}

const accraDateKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const shortDealDate = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
});
const shortDealDateWithYear = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const calendarYear = new Intl.DateTimeFormat("en", {
  timeZone: TIME_ZONE,
  year: "numeric",
});

/** Deal expiry phrasing in Accra time: "today at 1:43 pm", "tomorrow at 1:43 pm", or an absolute date. */
export function formatDealExpiry(value: string | Date, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return "";

  const todayKey = accraDateKey.format(now);
  const expiryKey = accraDateKey.format(date);
  const tomorrow = new Date(now.getTime() + DAY * 1_000);
  const tomorrowKey = accraDateKey.format(tomorrow);
  const time = timeOnly.format(date);

  if (expiryKey === todayKey) return `today at ${time}`;
  if (expiryKey === tomorrowKey) return `tomorrow at ${time}`;

  const sameYear = calendarYear.format(now) === calendarYear.format(date);
  return `${(sameYear ? shortDealDate : shortDealDateWithYear).format(date)} at ${time}`;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RELATIVE_LIMIT = 7 * DAY;

/** "just now", "5 minutes ago", "in 2 hours"; absolute date and time after a week. `now` is injectable for tests. */
export function formatRelative(value: string | Date, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return "";
  const diff = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diff);
  // A timestamp a little in the future is clock skew between the server and this device, not a future event.
  if (abs < 45 || (diff > 0 && diff < 120)) return "just now";
  if (abs >= RELATIVE_LIMIT) return dateTime.format(date);
  const sign = Math.sign(diff);
  if (abs < HOUR) return relative.format(sign * Math.max(1, Math.round(abs / MINUTE)), "minute");
  if (abs < DAY) return relative.format(sign * Math.round(abs / HOUR), "hour");
  return relative.format(sign * Math.round(abs / DAY), "day");
}
