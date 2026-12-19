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

const shortDealDate = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
});
const shortDealDateWithYear = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const calendarYear = new Intl.DateTimeFormat("en", {
  year: "numeric",
});
const localDealTime = new Intl.DateTimeFormat(LOCALE, {
  hour: "numeric",
  minute: "2-digit",
});

function isSameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** Deal expiry phrasing in the user's local time, including clear wording for midnight. */
export function formatDealExpiry(value: string | Date, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return "";

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const midnight = date.getHours() === 0 && date.getMinutes() === 0;
  const time = localDealTime.format(date);

  if (isSameLocalDay(date, now)) return midnight ? "tonight" : `today at ${time}`;
  if (isSameLocalDay(date, tomorrow)) {
    return `tomorrow at ${midnight ? "12:00 am" : time}`;
  }

  const sameYear = calendarYear.format(now) === calendarYear.format(date);
  return `${(sameYear ? shortDealDate : shortDealDateWithYear).format(date)} at ${
    midnight ? "midnight" : time
  }`;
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
