import { rowsOf } from "@/lib/money/money";
import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { safeEqualHex, sha256Hex } from "@/lib/security/crypto";
import { queueSms } from "@/lib/notifications/smsOutbox";
import { generateOtp } from "@/utils/helpers/codes";

export type OtpPurpose = "PHONE_VERIFY" | "PASSWORD_RESET" | "PHONE_CHANGE";

const hashCode = (userId: string, purpose: OtpPurpose, code: string) => sha256Hex(`${userId}:${purpose}:${code}`);

const MESSAGES: Record<OtpPurpose, (code: string, minutes: number) => string> = {
  PHONE_VERIFY: (c, m) => `Your ChooLink code is ${c}. It expires in ${m} minutes. Never share it with anyone.`,
  PASSWORD_RESET: (c, m) => `Your ChooLink password reset code is ${c}. It expires in ${m} minutes. If you did not ask for it, ignore this SMS.`,
  PHONE_CHANGE: (c, m) => `Your ChooLink code to confirm this new number is ${c}. It expires in ${m} minutes.`,
};

/**
 * SMS one-time codes. Only a hash is stored; each code has a short life and a capped number of attempts; a new code replaces the
 * previous one; codes cannot be requested more often than OTP_RESEND_SECONDS.
 */
/** SMS codes per phone number (all purposes together). */
const OTP_PER_PHONE_HOUR = 5;
const OTP_PER_PHONE_DAY = 10;

export const OtpService = {
  /** Issues a code and queues the SMS inside the caller's transaction. Returns timing hints for the app. */
  async issue(m: EntityManager, userId: string, purpose: OtpPurpose, phone: string) {
    const last = (await m.query(
      `SELECT created_at FROM user_otps WHERE user_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`, [userId, purpose])) as { created_at: Date }[];
    if (last[0]) {
      const wait = env.otpResendSeconds - (Date.now() - new Date(last[0].created_at).getTime()) / 1000;
      if (wait > 0) {
        throw appError(ErrorCodes.CODE_RESEND_TOO_SOON, `Please wait ${Math.ceil(wait)} seconds before asking for another code.`, 429, "code_resend_too_soon", undefined, { "Retry-After": String(Math.ceil(wait)) });
      }
    }
    // Hard caps per phone number, in the database (survive restarts, shared by every server): SMS cost and code guessing stay bounded.
    const sent = rowsOf<{ hour: number; day: number }>(await m.query(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour, count(*)::int AS day
         FROM user_otps WHERE phone = $1 AND created_at > now() - interval '24 hours'`, [phone]))[0];
    if (sent.hour >= OTP_PER_PHONE_HOUR || sent.day >= OTP_PER_PHONE_DAY) {
      const retry = sent.day >= OTP_PER_PHONE_DAY ? 6 * 3600 : 30 * 60;
      throw appError(ErrorCodes.CODE_RESEND_TOO_SOON, sent.day >= OTP_PER_PHONE_DAY
        ? "Too many codes were sent to this number today. Please try again later or contact ChooLink support."
        : "Too many codes were sent to this number. Please wait a while before asking again.", 429, "code_limit_reached", undefined, { "Retry-After": String(retry) });
    }
    await m.query(`UPDATE user_otps SET consumed_at = now() WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`, [userId, purpose]);
    const code = generateOtp();
    await m.query(
      `INSERT INTO user_otps (user_id, purpose, phone, code_hash, max_attempts, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(mins => $6))`,
      [userId, purpose, phone, hashCode(userId, purpose, code), env.otpMaxAttempts, env.otpTtlMinutes]);
    await queueSms(m, { to: phone, body: MESSAGES[purpose](code, env.otpTtlMinutes), kind: "OTP", eventType: `OTP_${purpose}`, userId });
    return { codeExpiresInSeconds: env.otpTtlMinutes * 60, resendAfterSeconds: env.otpResendSeconds };
  },

  /**
   * Checks a code in its OWN transaction, so a wrong attempt is counted even though the caller then fails the request.
   * On success the code is consumed and its phone number returned.
   */
  async check(userId: string, purpose: OtpPurpose, code: string): Promise<{ ok: true; phone: string } | { ok: false; message: string }> {
    if (!/^\d{6}$/.test(code)) return { ok: false, message: "The code must be 6 digits" };
    const db = await getDataSource();
    return db.transaction(async (m) => {
      const row = ((await m.query(
        `SELECT id, phone, code_hash, attempts, max_attempts, expires_at FROM user_otps
          WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [userId, purpose])) as { id: string; phone: string; code_hash: string; attempts: number; max_attempts: number; expires_at: Date }[])[0];
      if (!row || new Date(row.expires_at) <= new Date()) return { ok: false as const, message: "This code has expired. Ask for a new one." };
      if (row.attempts >= row.max_attempts) return { ok: false as const, message: "Too many wrong attempts. Ask for a new code." };
      if (!safeEqualHex(row.code_hash, hashCode(userId, purpose, code))) {
        await m.query(`UPDATE user_otps SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
        const left = row.max_attempts - row.attempts - 1;
        return { ok: false as const, message: left > 0 ? `Wrong code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Wrong code. Ask for a new code." };
      }
      await m.query(`UPDATE user_otps SET consumed_at = now() WHERE id = $1`, [row.id]);
      return { ok: true as const, phone: row.phone };
    });
  },
};

export const invalidCode = (message: string) => appError(ErrorCodes.INVALID_CODE, message, 400, "invalid_code");
