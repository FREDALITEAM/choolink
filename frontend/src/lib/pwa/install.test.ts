// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

describe("pwa install offer & snooze", () => {
  beforeEach(() => {
    vi.resetModules();
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers Android install after engagement even on the first visit, and snoozes for 7 days on dismiss", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));

    const mod = await import("./install");
    const { result } = renderHook(() => mod.useInstallState());

    expect(result.current.offer).toBeNull();
    expect(result.current.canNativeInstall).toBe(false);

    // Simulate Chrome firing beforeinstallprompt
    const promptFn = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: promptFn,
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    act(() => {
      window.dispatchEvent(event);
    });

    // Not offered until engaged or second visit
    expect(result.current.offer).toBeNull();
    expect(result.current.canNativeInstall).toBe(true);

    act(() => {
      mod.markInstallEngaged();
    });
    expect(result.current.offer).toBe("prompt");

    // Dismissing snoozes for 7 days rather than hiding permanently
    act(() => {
      mod.dismissInstall();
    });
    expect(result.current.offer).toBeNull();

    vi.setSystemTime(Date.now() + mod.INSTALL_SNOOZE_MS + 1000);
    act(() => {
      mod.markOrdered();
    });
    expect(result.current.offer).toBe("prompt");
  });

  it("detects WhatsApp in-app browser and iOS Safari properly", async () => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FBAN/WhatsApp]",
    });

    const mod1 = await import("./install");
    const hook1 = renderHook(() => mod1.useInstallState());
    expect(hook1.result.current.inAppBrowser).toBe(true);

    vi.resetModules();
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    });

    const mod2 = await import("./install");
    const hook2 = renderHook(() => mod2.useInstallState());
    act(() => {
      mod2.markInstallEngaged();
    });
    expect(hook2.result.current.offer).toBe("ios");
    expect(hook2.result.current.isIosSafari).toBe(true);
  });
});
