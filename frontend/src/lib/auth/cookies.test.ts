import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { NextResponse } from "next/server";
import { setSessionCookies } from "./cookies";

describe("setSessionCookies", () => {
  it("stores both tokens for their intended lifetimes", () => {
    const now = Date.now();
    const response = new NextResponse(null);
    setSessionCookies(response, {
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
      expiresIn: 900,
    });

    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(3);
    expect(cookies.find((cookie) => cookie.startsWith("cl_at="))).toContain("Max-Age=870");
    expect(cookies.find((cookie) => cookie.startsWith("cl_rt="))).toContain("Max-Age=2592000");
    expect(cookies.find((cookie) => cookie.startsWith("cl_rt="))).toContain("HttpOnly");

    const expiry = cookies.find((cookie) => cookie.startsWith("cl_at_exp="));
    expect(expiry).toContain("Max-Age=2592000");
    expect(expiry).not.toContain("HttpOnly");
    const expiresAt = Number(expiry?.match(/^cl_at_exp=(\d+)/)?.[1]);
    expect(expiresAt).toBeGreaterThanOrEqual(now + 900_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 900_000);
  });
});
