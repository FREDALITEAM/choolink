import { timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { Errors } from "@/lib/errors/errors";

/**
 * Background-job endpoints are not user endpoints: they accept ONLY `Authorization: Bearer <CRON_SECRET>`.
 * If CRON_SECRET is not configured the endpoints refuse every request (they never fall open).
 */
export function assertCronAuthorized(req: NextRequest): void {
  const secret = env.cronSecret;
  if (secret.length < 24) throw Errors.misconfigured("CRON_SECRET is not configured (minimum 24 characters)");
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw Errors.unauthorized("Invalid job credentials");
}
