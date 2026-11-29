import { describe, expect, it } from "vitest";
import { formatPhone, normalizeGhanaPhoneInput, parseGhanaPhone } from "./phone";

describe("normalizeGhanaPhoneInput", () => {
  it.each([
    ["241234567", "241234567"],
    ["024 123 4567", "241234567"],
    ["+233 24-123-4567", "241234567"],
    ["0241234567", "241234567"],
    ["24abc1234567", "241234567"],
    ["024 12a34-56789", "241234567"],
    ["1234567890123", "123456789"],
    ["", ""],
  ])("normalizes %s to nine national digits", (input, expected) => {
    expect(normalizeGhanaPhoneInput(input)).toBe(expected);
  });
});

describe("parseGhanaPhone", () => {
  it.each([
    "024 123 4567",
    "0241234567",
    "+233241234567",
    "233241234567",
    "241234567",
    "(024) 123-4567",
  ])("accepts %s", (input) => {
    expect(parseGhanaPhone(input)).toEqual({
      ok: true,
      e164: "+233241234567",
      national: "241234567",
    });
  });

  it("explains why a number is refused", () => {
    expect(parseGhanaPhone("")).toEqual({ ok: false, problem: "wrong_length" });
    expect(parseGhanaPhone("024123456")).toEqual({ ok: false, problem: "wrong_length" });
    expect(parseGhanaPhone("+234241234567")).toEqual({ ok: false, problem: "wrong_country" });
    expect(parseGhanaPhone("0024123456")).toEqual({ ok: false, problem: "wrong_country" });
    expect(parseGhanaPhone("024abc4567")).toEqual({ ok: false, problem: "invalid_characters" });
    expect(parseGhanaPhone("0141234567")).toEqual({ ok: false, problem: "invalid_number" });
  });
});

describe("formatPhone", () => {
  it("shows Ghana numbers in the national format", () => {
    expect(formatPhone("+233241234567")).toBe("024 123 4567");
  });

  it("leaves other values alone", () => {
    expect(formatPhone("+4412345")).toBe("+4412345");
    expect(formatPhone(null)).toBe("");
  });
});
