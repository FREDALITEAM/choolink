import { describe, expect, it } from "vitest";
import { visualViewportBottomOffset } from "./visualViewport";

describe("visualViewportBottomOffset", () => {
  it("returns no offset when the visible and layout viewports align", () => {
    expect(visualViewportBottomOffset(844, 844, 0)).toBe(0);
  });

  it("compensates for browser chrome below the visible viewport", () => {
    expect(visualViewportBottomOffset(844, 790, 0)).toBe(54);
  });

  it("accounts for a visual viewport shifted down within the layout viewport", () => {
    expect(visualViewportBottomOffset(844, 700, 24)).toBe(120);
  });

  it("never moves the dock below the layout viewport", () => {
    expect(visualViewportBottomOffset(844, 860, 0)).toBe(0);
  });

  it("returns a safe value for invalid viewport measurements", () => {
    expect(visualViewportBottomOffset(Number.NaN, 700, 0)).toBe(0);
    expect(visualViewportBottomOffset(844, 0, 0)).toBe(0);
  });
});
