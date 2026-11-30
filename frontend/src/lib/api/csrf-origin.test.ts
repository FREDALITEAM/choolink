import { describe, expect, it } from "vitest";
import { isAllowedCsrfOrigin } from "./csrf-origin";

describe("isAllowedCsrfOrigin", () => {
  it("allows the configured site origin, including localhost during development", () => {
    expect(isAllowedCsrfOrigin("http://localhost:3001", "http://localhost:3001")).toBe(true);
    expect(isAllowedCsrfOrigin("https://choolink.com", "https://choolink.com/")).toBe(true);
  });

  it("allows only explicitly configured additional origins", () => {
    expect(
      isAllowedCsrfOrigin(
        "https://preview.choolink.com",
        "https://choolink.com",
        "https://preview.choolink.com, https://admin.choolink.com",
      ),
    ).toBe(true);
    expect(
      isAllowedCsrfOrigin(
        "https://attacker.example",
        "https://choolink.com",
        "https://preview.choolink.com",
      ),
    ).toBe(false);
  });

  it("rejects malformed, non-HTTP, and non-origin URLs", () => {
    expect(isAllowedCsrfOrigin("null", "https://choolink.com")).toBe(false);
    expect(isAllowedCsrfOrigin("https://choolink.com/path", "https://choolink.com")).toBe(false);
    expect(isAllowedCsrfOrigin("ftp://choolink.com", "https://choolink.com")).toBe(false);
  });

  it("surfaces invalid origin configuration", () => {
    expect(() => isAllowedCsrfOrigin("https://choolink.com", "not-an-origin")).toThrow(
      "NEXT_PUBLIC_SITE_URL",
    );
    expect(() =>
      isAllowedCsrfOrigin("https://choolink.com", "https://choolink.com", "https://bad.example/path"),
    ).toThrow("ALLOWED_ORIGINS");
  });
});
