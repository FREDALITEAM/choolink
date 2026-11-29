import "server-only";
import { cacheLife } from "next/cache";
import { env } from "@/lib/env";
import type { ApiEnvelope } from "@/lib/api/types/common";
import type { ConfigDto } from "@/lib/api/types/config";

async function loadConfig(): Promise<ConfigDto> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const response = await fetch(`${env().API_URL}/api/v1/config`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`config ${response.status}`);
  const body = (await response.json()) as ApiEnvelope<ConfigDto>;
  if (!body.data) throw new Error("config empty");
  return body.data;
}

/**
 * The public app configuration, cached for five minutes. Failures are not cached; the app keeps working without it
 * (every reader has a default), so a backend hiccup never takes the whole site down.
 */
export async function getConfig(): Promise<ConfigDto | null> {
  try {
    return await loadConfig();
  } catch {
    return null;
  }
}
