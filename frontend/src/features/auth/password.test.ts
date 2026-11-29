import { describe, expect, it } from "vitest";
import { passwordChecks, passwordProblem } from "./password";

const unmet = (password: string, level: "standard" | "strong") =>
  passwordChecks(password, level)
    .filter((c) => !c.met)
    .map((c) => c.id);

describe("standard passwords (customers)", () => {
  it("needs 8 characters, a letter and a number", () => {
    expect(passwordProblem("abc12345", "standard")).toBeNull();
    expect(unmet("abc123", "standard")).toEqual(["length"]);
    expect(unmet("abcdefgh", "standard")).toEqual(["number"]);
    expect(unmet("12345678", "standard")).toEqual(["letter"]);
  });

  it("refuses spaces and over-long passwords", () => {
    expect(unmet("abc 12345", "standard")).toEqual(["spaces"]);
    expect(passwordProblem("a1".repeat(40), "standard")).toBe("Use no more than 72 characters.");
  });

  it("treats an empty password as failing every rule", () => {
    expect(unmet("", "standard")).toEqual(["length", "letter", "number", "spaces"]);
  });
});

describe("strong passwords (administrators)", () => {
  it("also needs lower, upper and a special character", () => {
    expect(passwordProblem("Abcdef1!", "strong")).toBeNull();
    expect(unmet("abcdef12", "strong")).toEqual(["upper", "special"]);
    expect(unmet("ABCDEF12!", "strong")).toEqual(["lower"]);
  });

  it("names what is missing", () => {
    expect(passwordProblem("abcdef12", "strong")).toBe(
      "Password needs: an uppercase letter, a special character.",
    );
  });
});
