import "server-only";
import { notFound } from "next/navigation";
import { getConfig } from "@/lib/config/server";

/** Community pages are 404 when the platform switches the feature off (`community.enabled`). */
export async function requireCommunityEnabled() {
  const config = await getConfig();
  if (config?.settings["community.enabled"] === false) notFound();
}
