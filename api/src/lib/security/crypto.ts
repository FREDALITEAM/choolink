import { createHash, randomBytes, timingSafeEqual } from "crypto";
import bcrypt from "bcrypt";
import { env } from "@/config/env";

export const sha256Hex = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Cryptographically secure random token, URL-safe. 32 bytes = 256 bits of entropy by default. */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, env.bcryptRounds);

export const verifyPassword = (plain: string, hash: string): Promise<boolean> => bcrypt.compare(plain, hash);

// A real bcrypt hash of a random value, computed once. Comparing against it when the account
// does not exist makes "unknown email" take as long as "wrong password" (no timing oracle).
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= bcrypt.hash(randomToken(16), env.bcryptRounds);
  await bcrypt.compare(plain, await dummyHash);
}
