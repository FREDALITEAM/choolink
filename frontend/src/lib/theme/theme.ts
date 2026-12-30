"use client";

import { useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";

export const LIGHT_THEME_COLOR = "#F5F7FA";
export const DARK_THEME_COLOR = "#0B111B";

const STORAGE_KEY = "choolink.theme";
const CHANGE_EVENT = "choolink:theme-change";

let currentPreference: ThemePreference | undefined;
let systemListenerInstalled = false;

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function readPreference(): ThemePreference {
  if (currentPreference) return currentPreference;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    currentPreference = isThemePreference(stored) ? stored : "system";
  } catch {
    currentPreference = "system";
  }
  return currentPreference;
}

function applyPreference(preference: ThemePreference) {
  const root = document.documentElement;
  const isDark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.themePreference = preference;
  root.dataset.theme = isDark ? "dark" : "light";
  root.style.colorScheme = isDark ? "dark" : "light";

  const color = isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length > 0) {
    for (const meta of metas) {
      meta.content = color;
    }
  }
}

function syncFromStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  currentPreference = isThemePreference(event.newValue) ? event.newValue : "system";
  applyPreference(currentPreference);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function syncSystemTheme() {
  if (readPreference() === "system") applyPreference("system");
}

function installSystemListener() {
  if (systemListenerInstalled) return;
  systemListenerInstalled = true;
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncSystemTheme);
}

function subscribe(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", syncFromStorage);
  installSystemListener();
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("storage", syncFromStorage);
  };
}

function getSnapshot(): ThemePreference {
  return readPreference();
}

function getServerSnapshot(): ThemePreference {
  return "system";
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function ThemeRuntime() {
  useThemePreference();
  return null;
}

export function setThemePreference(preference: ThemePreference): boolean {
  currentPreference = preference;
  applyPreference(preference);
  installSystemListener();

  let persisted = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    persisted = false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return persisted;
}

export const themeStorageKey = STORAGE_KEY;
