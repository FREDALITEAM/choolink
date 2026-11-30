import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { accessTokenExpiresAt } from "./access-token-expiry";

describe("accessTokenExpiresAt", () => {
  it("reads the JWT expiry for client-side refresh scheduling", () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 900;
    const payload = Buffer.from(JSON.stringify({ exp: expiresAt })).toString("base64url");
    expect(accessTokenExpiresAt(`header.${payload}.signature`)).toBe(expiresAt * 1000);
  });

  it.each(["", "not-a-jwt", "header.invalid.signature"])(
    "returns null for an unusable token (%s)",
    (token) => {
      expect(accessTokenExpiresAt(token)).toBeNull();
    },
  );
});
