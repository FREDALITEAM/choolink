import { describe, expect, it } from "vitest";
import { formatDateTime, formatDealExpiry, formatLongDate, formatRelative } from "./dates";

const now = new Date("2026-03-10T12:00:00Z");

describe("formatRelative", () => {
  it("is relative for recent times", () => {
    expect(formatRelative("2026-03-10T11:59:50Z", now)).toBe("just now");
    expect(formatRelative("2026-03-10T11:55:00Z", now)).toBe("5 minutes ago");
    expect(formatRelative("2026-03-10T09:00:00Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-03-08T12:00:00Z", now)).toBe("2 days ago");
  });

  it("handles the future, for example a Pay for Me expiry", () => {
    expect(formatRelative("2026-03-10T12:30:00Z", now)).toBe("in 30 minutes");
  });

  it("is absolute after a week, in Accra time", () => {
    expect(formatRelative("2026-02-01T08:30:00Z", now)).toBe(
      formatDateTime("2026-02-01T08:30:00Z"),
    );
  });

  it("returns an empty string for a bad date", () => {
    expect(formatRelative("not a date", now)).toBe("");
  });
});

describe("formatRelative and clock skew", () => {
  it("treats a timestamp up to two minutes ahead as now", () => {
    expect(formatRelative("2026-03-10T12:01:30Z", new Date("2026-03-10T12:00:00Z"))).toBe(
      "just now",
    );
  });
});

describe("formatLongDate", () => {
  it("uses Accra's calendar date regardless of the runtime timezone", () => {
    expect(formatLongDate("2026-03-10T23:30:00Z")).toBe("Tuesday 10 March");
  });
});

describe("formatDealExpiry", () => {
  const now = new Date("2026-03-10T12:00:00Z");

  it("uses today and tomorrow in Accra time", () => {
    expect(formatDealExpiry("2026-03-10T13:43:00Z", now)).toBe("today at 1:43 pm");
    expect(formatDealExpiry("2026-03-11T13:43:00Z", now)).toBe("tomorrow at 1:43 pm");
  });

  it("uses an unambiguous date for later expiries", () => {
    expect(formatDealExpiry("2026-03-12T13:43:00Z", now)).toBe("12 Mar at 1:43 pm");
    expect(formatDealExpiry("2027-03-12T13:43:00Z", now)).toBe("12 Mar 2027 at 1:43 pm");
  });

  it("returns an empty string for invalid dates", () => {
    expect(formatDealExpiry("not a date", now)).toBe("");
  });
});
