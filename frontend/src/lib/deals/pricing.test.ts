import { describe, expect, it } from "vitest";
import { localDateTimeValue, previewDealPrice } from "./pricing";

describe("previewDealPrice", () => {
  it("rounds to the nearest ten pesewas when the result is in range", () => {
    expect(previewDealPrice("20.00", 20, 5, 70)).toBe("16.00");
    expect(previewDealPrice("19.99", 20, 5, 70)).toBe("16.00");
  });

  it("falls back to pesewa precision when the ten-pesewa price violates the range", () => {
    expect(previewDealPrice("1.00", 5, 5, 70)).toBe("0.95");
  });

  it("does not produce invalid or non-discounted prices", () => {
    expect(previewDealPrice("0.00", 20)).toBeNull();
    expect(previewDealPrice("10.00", 100)).toBeNull();
    expect(previewDealPrice("0.01", 20)).toBeNull();
  });
});

describe("localDateTimeValue", () => {
  it("formats a local datetime input value without a timezone suffix", () => {
    expect(localDateTimeValue(new Date("2026-03-10T12:34:00.000Z"))).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
    );
  });
});
