// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  setThemePreference,
  themeStorageKey,
  useThemePreference,
} from "./theme";

const systemListeners: ((event: MediaQueryListEvent) => void)[] = [];
let systemIsDark = true;
const systemPreference = {
  get matches() {
    return systemIsDark;
  },
  media: "(prefers-color-scheme: dark)",
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
    systemListeners.push(listener);
  }),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(() => true),
} as unknown as MediaQueryList;

describe("theme preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-theme-preference");
    document.documentElement.style.removeProperty("color-scheme");
    document.head.innerHTML = `<meta name="theme-color" content="${LIGHT_THEME_COLOR}">`;
    systemIsDark = true;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => systemPreference),
    });
  });

  it("defaults to system so first-time visits follow the device theme", () => {
    const { result } = renderHook(() => useThemePreference());

    expect(result.current).toBe("system");
    expect(window.localStorage.getItem(themeStorageKey)).toBeNull();
  });

  it("persists an explicit dark or light preference and updates browser theme color", () => {
    expect(setThemePreference("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themePreference).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      DARK_THEME_COLOR,
    );
    expect(window.localStorage.getItem(themeStorageKey)).toBe("dark");

    expect(setThemePreference("light")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      LIGHT_THEME_COLOR,
    );
  });

  it("follows system color preference and changes when the device setting changes", () => {
    setThemePreference("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(themeStorageKey)).toBe("system");

    systemIsDark = false;
    for (const listener of systemListeners) {
      listener({ matches: false } as MediaQueryListEvent);
    }

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.themePreference).toBe("system");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});
