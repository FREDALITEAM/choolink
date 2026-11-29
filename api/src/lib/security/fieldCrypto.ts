import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "crypto";
import { env } from "@/config/env";
import { Errors } from "@/lib/errors/errors";

/**
 * Field-level encryption for sensitive personal data (AES-256-GCM, random 96-bit nonce per value).
 * Format: v1.<nonce>.<tag>.<ciphertext> (base64url). The key never leaves the environment.
 */
function key(): Buffer {
  const raw = env.dataEncryptionKey;
  const buf = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (buf.length !== 32) throw Errors.misconfigured("DATA_ENCRYPTION_KEY is missing or is not a 32-byte base64 key. Run `npm run keys:data` and add it to .env.");
  return buf;
}

export const fieldCryptoReady = (): boolean => Buffer.from(env.dataEncryptionKey || "", "base64").length === 32;

export function encryptField(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decryptField(packed: string): string {
  const [v, iv, tag, data] = packed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unsupported encrypted value");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

/** Keyed hash for equality lookups ("is this card already registered?") without storing the number itself. */
export const blindIndex = (value: string): string => createHmac("sha256", key()).update(value).digest("hex");
