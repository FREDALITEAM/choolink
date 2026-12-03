import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { failureStreak, nextPollDelay } from "./polling";

const ok = (n: number) => ({ dataUpdateCount: n, errorUpdateCount: 0, dataUpdatedAt: n * 10, errorUpdatedAt: 0, error: null });

describe("failureStreak", () => {
  it("counts failures in a row and resets on success", () => {
    const key = {};
    expect(failureStreak(key, ok(1))).toBe(0);
    const failed = (errors: number) => ({ ...ok(1), errorUpdateCount: errors, errorUpdatedAt: 100 + errors, error: new Error("x") });
    expect(failureStreak(key, failed(1))).toBe(1);
    expect(failureStreak(key, failed(2))).toBe(2);
    expect(failureStreak(key, failed(2))).toBe(2);
    expect(failureStreak(key, failed(4))).toBe(4);
    expect(failureStreak(key, { ...ok(2), errorUpdateCount: 4, errorUpdatedAt: 104, dataUpdatedAt: 200 })).toBe(0);
  });
});

describe("nextPollDelay", () => {
  const failedState = (error: unknown) => ({ ...ok(1), errorUpdateCount: 1, errorUpdatedAt: 999, error });

  it("keeps the normal rhythm while polls succeed", () => {
    expect(nextPollDelay(12_000, ok(3), 0)).toBe(12_000);
  });

  it("slows to 30 s, then 60 s, after repeated failures", () => {
    const state = failedState(new Error("down"));
    expect(nextPollDelay(12_000, state, 1)).toBe(12_000);
    expect(nextPollDelay(12_000, state, 2)).toBe(30_000);
    expect(nextPollDelay(12_000, state, 4)).toBe(60_000);
  });

  it("waits at least a minute, or the Retry-After, after a 429", () => {
    const limited = (seconds?: number) =>
      new ApiError({ status: 429, code: "CHL_E0019", key: "rate_limited", message: "x", retryAfterSeconds: seconds });
    expect(nextPollDelay(10_000, failedState(limited()), 1)).toBe(60_000);
    expect(nextPollDelay(10_000, failedState(limited(90)), 1)).toBe(90_000);
    expect(nextPollDelay(10_000, failedState(limited(3600)), 1)).toBe(300_000);
  });
});
