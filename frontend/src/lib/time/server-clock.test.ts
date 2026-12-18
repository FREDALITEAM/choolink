import { describe, expect, it } from "vitest";
import { createServerClock } from "./server-clock";

describe("createServerClock", () => {
  it("uses the local clock until it has a valid server time sample", () => {
    const clock = createServerClock({
      wallNow: () => 1234,
      monotonicNow: () => 10,
    });

    expect(clock.now()).toBe(1234);
    expect(clock.observe(null, 0, 100)).toBe(false);
    expect(clock.now()).toBe(1234);
  });

  it("anchors server time at the request midpoint and advances monotonically", () => {
    let monotonicNow = 1200;
    const clock = createServerClock({
      wallNow: () => 50_000,
      monotonicNow: () => monotonicNow,
    });

    expect(clock.observe("Thu, 01 Jan 1970 00:01:40 GMT", 1000, 1200)).toBe(true);
    expect(clock.now()).toBe(100_600);

    monotonicNow = 2200;
    expect(clock.now()).toBe(101_600);
  });

  it("rejects invalid server timestamps and implausibly slow samples", () => {
    const clock = createServerClock({
      wallNow: () => 9876,
      monotonicNow: () => 20_000,
    });

    expect(clock.observe("not a date", 0, 100)).toBe(false);
    expect(clock.observe("Thu, 01 Jan 1970 00:01:40 GMT", 0, 10_001)).toBe(false);
    expect(clock.now()).toBe(9876);
  });
});
