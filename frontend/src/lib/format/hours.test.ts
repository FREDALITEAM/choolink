import { describe, expect, it } from "vitest";
import { describeOpening, nextOpening, type HourRangeDto } from "./hours";

const hours: HourRangeDto[] = [
  { dayOfWeek: 1, opensAt: "08:00", closesAt: "17:00" },
  { dayOfWeek: 2, opensAt: "08:00", closesAt: "12:00" },
  { dayOfWeek: 2, opensAt: "15:00", closesAt: "20:00" },
];

describe("nextOpening", () => {
  it("finds a later opening today", () => {
    const next = nextOpening(hours, new Date("2026-11-24T10:00:00Z")); // Tuesday
    expect(next && describeOpening(next)).toBe("opens 15:00");
  });

  it("says tomorrow", () => {
    const next = nextOpening(hours, new Date("2026-11-23T20:00:00Z")); // Monday evening
    expect(next && describeOpening(next)).toBe("opens tomorrow 8:00");
  });

  it("names the weekday when it is further away", () => {
    const next = nextOpening(hours, new Date("2026-11-21T10:00:00Z")); // Saturday
    expect(next && describeOpening(next)).toBe("opens Mon 8:00");
  });

  it("wraps around to the same weekday next week", () => {
    const next = nextOpening(
      [{ dayOfWeek: 1, opensAt: "08:00", closesAt: "09:00" }],
      new Date("2026-11-23T09:30:00Z"),
    );
    expect(next).toEqual({ daysAhead: 7, dayOfWeek: 1, opensAt: "08:00" });
  });

  it("returns null when there are no hours", () => {
    expect(nextOpening([], new Date())).toBeNull();
  });
});
