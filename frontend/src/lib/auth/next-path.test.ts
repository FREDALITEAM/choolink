import { describe, expect, it } from "vitest";
import { safeNext } from "./next-path";

describe("safeNext", () => {
  it("keeps local paths with their query", () => {
    expect(safeNext("/orders/42?tab=active")).toBe("/orders/42?tab=active");
  });

  it("refuses anything that could leave the site", () => {
    for (const bad of [
      "//evil.com",
      "/\\evil.com",
      "https://evil.com",
      "evil.com",
      "javascript:alert(1)",
      "/a\nb",
    ]) {
      expect(safeNext(bad)).toBe("/");
    }
  });

  it("uses the fallback when nothing is given", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined, "/orders")).toBe("/orders");
  });
});
