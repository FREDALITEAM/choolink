import { describe, expect, it } from "vitest";
import { assessSlow, hintIsSlow } from "./useOnline";

describe("hintIsSlow", () => {
  it("trusts the browser's 2G and very-high-latency hints", () => {
    expect(hintIsSlow({ effectiveType: "2g" })).toBe(true);
    expect(hintIsSlow({ effectiveType: "slow-2g" })).toBe(true);
    expect(hintIsSlow({ effectiveType: "4g", rtt: 1800 })).toBe(true);
    expect(hintIsSlow({ effectiveType: "4g", rtt: 150 })).toBe(false);
    expect(hintIsSlow(undefined)).toBe(false);
  });
});

describe("assessSlow", () => {
  it("needs 3 slow answers out of the last 5 before calling the connection slow", () => {
    expect(assessSlow(false, [3000, 3000])).toBe(false);
    expect(assessSlow(false, [3000, 400, 3000])).toBe(false);
    expect(assessSlow(false, [3000, 400, 3000, 500, 4000])).toBe(true);
  });

  it("only goes back to normal after 3 fast answers in a row (no flicker)", () => {
    expect(assessSlow(true, [3000, 3000, 3000, 500])).toBe(true);
    expect(assessSlow(true, [3000, 500, 600, 1500])).toBe(true);
    expect(assessSlow(true, [3000, 500, 600, 700])).toBe(false);
  });

  it("follows the browser hint whatever the samples say", () => {
    expect(assessSlow(false, [100, 100, 100], { effectiveType: "2g" })).toBe(true);
  });
});
