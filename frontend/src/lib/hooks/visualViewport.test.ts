import { describe, expect, it } from "vitest";
import { visualViewportBottomOffset } from "./visualViewport";

describe("visualViewportBottomOffset", () => {
  it("does not adjust a fixed element already aligned to the visual viewport", () => {
    expect(visualViewportBottomOffset(790, 0, 790, 0)).toBe(0);
  });

  it("removes an offset if Safari already anchors the bar to the visual viewport", () => {
    expect(visualViewportBottomOffset(736, 54, 790, 0)).toBe(0);
  });

  it("compensates when a fixed element remains at the layout viewport bottom", () => {
    expect(visualViewportBottomOffset(844, 0, 790, 0)).toBe(54);
  });

  it("includes the visual viewport offset within the layout viewport", () => {
    expect(visualViewportBottomOffset(844, 0, 700, 24)).toBe(120);
  });

  it("removes the prior correction before recalculating", () => {
    expect(visualViewportBottomOffset(790, 54, 790, 0)).toBe(54);
  });

  it("supports a correction in either direction", () => {
    expect(visualViewportBottomOffset(790, 0, 844, 0)).toBe(-54);
  });

  it("returns a safe value for invalid viewport measurements", () => {
    expect(visualViewportBottomOffset(Number.NaN, 0, 700, 0)).toBe(0);
    expect(visualViewportBottomOffset(844, 0, 0, 0)).toBe(0);
  });
});
