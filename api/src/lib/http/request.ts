import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { Errors } from "@/lib/errors/errors";

export const MAX_JSON_BYTES = 1024 * 1024; // 1 MB

/**
 * Best-effort client IP behind reverse proxies. TRUSTED_PROXY_COUNT is the number of proxies
 * that append to X-Forwarded-For (Render = 1); we take the entry that many hops from the right,
 * so a client-supplied X-Forwarded-For prefix cannot spoof the address used for rate limiting.
 */
/**
 * The web app (BFF) calls the API from its own servers, so without help every visitor would look like the same IP and share one
 * rate-limit budget. The BFF therefore sends the visitor's IP with an HMAC signature (shared secret BFF_CLIENT_IP_SECRET):
 *   x-choolink-client-ip: <ip>   x-choolink-client-ip-ts: <unix seconds>   x-choolink-client-ip-sig: hex HMAC-SHA256(secret, "<ip>.<ts>")
 * It is trusted only with a valid signature made within the last 2 minutes; anything else is ignored (never an error).
 */
const SIGNED_IP_MAX_AGE_S = 120;
function signedClientIp(req: NextRequest): string | null {
  const secret = env.bffClientIpSecret;
  if (!secret) return null;
  const ip = req.headers.get("x-choolink-client-ip")?.trim();
  const ts = req.headers.get("x-choolink-client-ip-ts")?.trim();
  const sig = req.headers.get("x-choolink-client-ip-sig")?.trim().toLowerCase();
  if (!ip || !ts || !sig || ip.length > 64 || !/^[0-9a-f:.]+$/i.test(ip) || !/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return null;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > SIGNED_IP_MAX_AGE_S) return null;
  const expected = createHmac("sha256", secret).update(`${ip}.${ts}`).digest();
  const given = Buffer.from(sig, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected) ? ip : null;
}

export function getClientIp(req: NextRequest): string {
  const signed = signedClientIp(req);
  if (signed) return signed;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[Math.max(0, parts.length - env.trustedProxyCount)] ?? parts[0];
  }
  // x-real-ip is set by the caller when nothing sits in front of the API, so it is only trusted outside production.
  return (!env.isProd && req.headers.get("x-real-ip")?.trim()) || "unknown";
}

function parseJsonObject(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Errors.invalidInput("Request body is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw Errors.invalidInput("Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

/**
 * Reads the request body as bytes, stopping as soon as more than `maxBytes` have arrived. A declared Content-Length is only a hint
 * (a chunked body has none), so the limit is enforced on what is actually received and never buffers more than the limit.
 */
export async function readBoundedBytes(req: NextRequest, maxBytes: number, tooLarge: () => Error = () => Errors.payloadTooLarge()): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw tooLarge();
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/** The body as text, size-capped while it is being read. */
export async function readText(req: NextRequest, maxBytes: number): Promise<string> {
  return (await readBoundedBytes(req, maxBytes)).toString("utf8");
}

/** Reads and validates a REQUIRED JSON object body (size-capped, Content-Type enforced). */
export async function readJsonObject(req: NextRequest, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) {
    throw Errors.unsupportedMedia("Content-Type must be application/json");
  }
  const text = await readText(req, maxBytes);
  if (!text.trim()) throw Errors.emptyRequest();
  return parseJsonObject(text);
}

/** JSON body that may be omitted (POST actions whose body is optional). */
export async function readOptionalJsonObject(req: NextRequest, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  const text = await readText(req, maxBytes);
  if (!text.trim()) return {};
  return parseJsonObject(text);
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export async function readFormData(req: NextRequest): Promise<FormData> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("multipart/form-data")) {
    throw Errors.unsupportedMedia("Content-Type must be multipart/form-data");
  }
  // Read at most the allowed size from the wire, then let the standard parser build the form from those bytes.
  const bytes = await readBoundedBytes(req, MAX_UPLOAD_BYTES + 512 * 1024, () => Errors.payloadTooLarge("Upload is too large"));
  try {
    return await new Response(new Uint8Array(bytes), { headers: { "content-type": type } }).formData();
  } catch {
    throw Errors.invalidInput("Malformed multipart form data");
  }
}
