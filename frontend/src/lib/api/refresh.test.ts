import { describe, expect, it, vi } from "vitest";
import { createRefresher, type RefreshResult } from "./refresh";

const ok = (n: number): RefreshResult => ({
  ok: true,
  tokens: { accessToken: `at${n}`, refreshToken: `rt${n}`, tokenType: "Bearer", expiresIn: 900 },
});

describe("createRefresher", () => {
  it("shares one refresh between parallel requests with the same refresh token", async () => {
    const refresh = vi.fn(async () => ok(1));
    const refreshOnce = createRefresher(refresh);
    const results = await Promise.all([refreshOnce("old"), refreshOnce("old"), refreshOnce("old")]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r === results[0])).toBe(true);
  });

  it("lets a straggler that still carries the old token reuse the result for a short while", async () => {
    let time = 0;
    const refresh = vi.fn(async () => ok(1));
    const refreshOnce = createRefresher(refresh, { reuseMs: 30_000, now: () => time });
    await refreshOnce("old");
    time = 10_000;
    await refreshOnce("old");
    expect(refresh).toHaveBeenCalledTimes(1);
    time = 31_000;
    await refreshOnce("old");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does not remember failures", async () => {
    const refresh = vi
      .fn<(token: string) => Promise<RefreshResult>>()
      .mockResolvedValueOnce({ ok: false, network: true })
      .mockResolvedValueOnce(ok(2));
    const refreshOnce = createRefresher(refresh);
    expect(await refreshOnce("old")).toEqual({ ok: false, network: true });
    expect(await refreshOnce("old")).toEqual(ok(2));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("treats a thrown error as a network failure", async () => {
    const refreshOnce = createRefresher(async () => {
      throw new Error("boom");
    });
    expect(await refreshOnce("old")).toEqual({ ok: false, network: true });
  });

  it("keeps different refresh tokens apart", async () => {
    const refresh = vi.fn(async (token: string) => ok(token === "a" ? 1 : 2));
    const refreshOnce = createRefresher(refresh);
    await Promise.all([refreshOnce("a"), refreshOnce("b")]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
