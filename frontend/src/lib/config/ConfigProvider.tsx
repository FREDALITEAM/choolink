"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ConfigDto } from "@/lib/api/types/config";

const ConfigContext = createContext<ConfigDto | null>(null);

export function ConfigProvider({
  config,
  children,
}: {
  config: ConfigDto | null;
  children: ReactNode;
}) {
  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>;
}

/** The public config, or null when the backend could not be reached at render time. */
export function useConfig(): ConfigDto | null {
  return useContext(ConfigContext);
}

/** A public platform setting with a default for when the config is missing. */
export function useSetting<T extends string | number | boolean | null>(
  key: string,
  fallback: T,
): T {
  const value = useConfig()?.settings[key];
  return value === undefined ? fallback : (value as T);
}
