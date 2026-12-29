import { describe, expect, it } from "vitest";
import { hasExternalSmsLink, smsMeasure } from "./message-utils";

describe("smsMeasure", () => {
  it("uses GSM-7 single and multipart limits, including extension characters", () => {
    expect(smsMeasure("a".repeat(160))).toMatchObject({ count: 160, parts: 1, encoding: "GSM-7" });
    expect(smsMeasure("a".repeat(161))).toMatchObject({ count: 161, parts: 2, encoding: "GSM-7" });
    expect(smsMeasure("^".repeat(80))).toMatchObject({ count: 80, parts: 1, encoding: "GSM-7" });
    expect(smsMeasure("^".repeat(81))).toMatchObject({ count: 81, parts: 2, encoding: "GSM-7" });
  });

  it("uses Unicode segment units for non-GSM characters and emoji", () => {
    expect(smsMeasure("あ".repeat(70))).toMatchObject({ count: 70, parts: 1, encoding: "Unicode" });
    expect(smsMeasure("あ".repeat(71))).toMatchObject({ count: 71, parts: 2, encoding: "Unicode" });
    expect(smsMeasure("😀".repeat(36))).toMatchObject({ count: 36, parts: 2, encoding: "Unicode" });
  });
});

describe("hasExternalSmsLink", () => {
  it("allows ChooLink domains and rejects other web addresses", () => {
    expect(hasExternalSmsLink("Visit https://www.choolink.com/offers")).toBe(false);
    expect(hasExternalSmsLink("Visit offers.choolink.com/now")).toBe(false);
    expect(hasExternalSmsLink("Visit https://example.com and https://choolink.com")).toBe(true);
    expect(hasExternalSmsLink("Visit example.com")).toBe(true);
    expect(hasExternalSmsLink("No link in this message")).toBe(false);
  });
});
