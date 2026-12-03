import { connection } from "next/server";

/**
 * Reachability check for the connection monitor (lib/hooks/useOnline.ts): answered fresh on every request, never cached,
 * touches nothing. It proves the device can reach ChooLink itself, which the browser's own "online" flag cannot (captive
 * portals, data bundles that ran out, Wi-Fi with no internet).
 */
const headers = { "Cache-Control": "no-store" };

export async function GET() {
  await connection();
  return new Response(null, { status: 204, headers });
}

export async function HEAD() {
  await connection();
  return new Response(null, { status: 204, headers });
}
