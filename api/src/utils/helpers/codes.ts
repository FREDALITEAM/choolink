import { randomBytes, randomInt } from "crypto";

// Crockford-style base32 without I, L, O, U, 0, 1: easy to read out over the phone.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Human order code, e.g. "CL-7K4M9Q" (6 random characters ≈ 7×10^8 combinations; uniqueness enforced by the database). */
export function generateOrderCode(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `CL-${s}`;
}

/** 6-digit collection / delivery code. Read out by the customer at handover; attempts are capped per order. */
/** 2-digit collection code for PICKUP orders (delivery orders have none). Wrong guesses are capped by orders.handover_max_attempts. */
export const generateHandoverCode = (): string => String(randomInt(0, 100)).padStart(2, "0");

/** 6-digit SMS code. */
export const generateOtp = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Paystack transaction reference: unguessable, URL-safe, recognisably ChooLink's. */
export const generatePaymentReference = (): string => `CLP-${randomBytes(12).toString("hex")}`;
