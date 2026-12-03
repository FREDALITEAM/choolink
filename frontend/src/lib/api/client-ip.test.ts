import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { clientIpHeaders, normalizeIp, signClientIp, trustedClientIp } from "./client-ip";

const SECRET = "s".repeat(40);

describe("normalizeIp", () => {
  it("accepts IPv4 and IPv6 and takes the first of a list", () => {
    expect(normalizeIp("41.66.1.2")).toBe("41.66.1.2");
    expect(normalizeIp("2001:DB8::1")).toBe("2001:db8::1");
    expect(normalizeIp(" 41.66.1.2, 10.0.0.1")).toBe("41.66.1.2");
    expect(normalizeIp("::ffff:41.66.1.2")).toBe("41.66.1.2");
  });

  it("refuses anything that is not an address", () => {
    expect(normalizeIp(null)).toBeNull();
    expect(normalizeIp("")).toBeNull();
    expect(normalizeIp("unknown")).toBeNull();
    expect(normalizeIp("41.66.1.2:443")).toBeNull();
    expect(normalizeIp("<script>")).toBeNull();
    expect(normalizeIp("999.1.1.1")).toBeNull();
  });
});

describe("trustedClientIp", () => {
  const headers = (h: Record<string, string>) => new Headers(h);

  it("on Vercel uses the platform headers and ignores a forged x-forwarded-for", () => {
    const h = headers({ "x-forwarded-for": "6.6.6.6", "x-vercel-forwarded-for": "41.66.1.2" });
    expect(trustedClientIp(h, { onVercel: true, production: true })).toBe("41.66.1.2");
    expect(trustedClientIp(headers({ "x-real-ip": "41.66.1.3" }), { onVercel: true, production: true })).toBe("41.66.1.3");
    expect(trustedClientIp(headers({ "x-forwarded-for": "6.6.6.6" }), { onVercel: true, production: true })).toBeNull();
  });

  it("in production off Vercel trusts nothing the browser could send", () => {
    const h = headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "6.6.6.7" });
    expect(trustedClientIp(h, { onVercel: false, production: true })).toBeNull();
  });

  it("in development accepts x-forwarded-for so the flow can be tested", () => {
    expect(trustedClientIp(headers({ "x-forwarded-for": "127.0.0.1" }), { onVercel: false, production: false })).toBe("127.0.0.1");
  });
});

describe("signClientIp", () => {
  it("signs '<ip>.<ts>' with HMAC-SHA256 in hex, ts in unix seconds", () => {
    const h = signClientIp("41.66.1.2", SECRET, 1_800_000_000_500);
    expect(h["x-choolink-client-ip"]).toBe("41.66.1.2");
    expect(h["x-choolink-client-ip-ts"]).toBe("1800000000");
    expect(h["x-choolink-client-ip-sig"]).toBe(createHmac("sha256", SECRET).update("41.66.1.2.1800000000").digest("hex"));
    expect(h["x-choolink-client-ip-sig"]).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("clientIpHeaders", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sends nothing without a long enough secret", () => {
    vi.stubEnv("BFF_CLIENT_IP_SECRET", "short");
    vi.stubEnv("VERCEL", "1");
    expect(clientIpHeaders(new Headers({ "x-vercel-forwarded-for": "41.66.1.2" }))).toEqual({});
  });

  it("signs the platform IP when configured", () => {
    vi.stubEnv("BFF_CLIENT_IP_SECRET", SECRET);
    vi.stubEnv("VERCEL", "1");
    const h = clientIpHeaders(new Headers({ "x-vercel-forwarded-for": "41.66.1.2" }));
    expect(h["x-choolink-client-ip"]).toBe("41.66.1.2");
    expect(h["x-choolink-client-ip-sig"]).toMatch(/^[0-9a-f]{64}$/);
  });
});
