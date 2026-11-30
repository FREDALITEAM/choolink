import { describe, expect, it } from "vitest";
import { formatDateTime, formatLongDate, formatRelative } from "./dates";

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
