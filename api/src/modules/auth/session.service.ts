import { randomUUID } from "crypto";
import type { EntityManager } from "typeorm";
import { env } from "@/config/env";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import type { RequestMeta } from "@/lib/auth/actor";

/**
 * Refresh tokens look like `<sessionId>.<secret>`. Only sha256(secret) is stored. Embedding the session id lets us (a) locate the
 * session in O(1) and (b) detect REUSE: if the session exists but the secret does not match, a previously rotated token was replayed
 * (likely stolen), so the whole session is revoked. (Same scheme as MaxExeat.)
 */
export const buildRefreshToken = (sessionId: string, secret: string) => `${sessionId}.${secret}`;
export function parseRefreshToken(token: unknown): { sessionId: string; secret: string } | null {
  if (typeof token !== "string" || token.length > 200) return null;
  const i = token.indexOf(".");
  if (i < 36) return null;
  const sessionId = token.slice(0, i);
  const secret = token.slice(i + 1);
  return /^[0-9a-f-]{36}$/i.test(sessionId) && secret.length >= 20 ? { sessionId, secret } : null;
}

export async function createSession(m: EntityManager, userId: string, meta: RequestMeta): Promise<{ sessionId: string; refreshToken: string }> {
  const sessionId = randomUUID();
  const secret = randomToken(32);
  await m.query(
    `INSERT INTO user_sessions (id, user_id, refresh_token_hash, user_agent, ip_address, last_used_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, now(), now() + make_interval(days => $6))`,
    [sessionId, userId, sha256Hex(secret), meta.userAgent ?? null, meta.ip && meta.ip !== "unknown" ? meta.ip : null, env.refreshTokenTtlDays]);

  // Cap concurrent sessions: revoke the least-recently-used beyond the limit (their push devices go with them).
  const surplus = (await m.query(
    `SELECT id FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY last_used_at DESC OFFSET $2`,
    [userId, env.maxSessionsPerUser])) as { id: string }[];
  for (const s of surplus) {
    await m.query(`UPDATE user_sessions SET revoked_at = now(), revoked_reason = 'SESSION_LIMIT' WHERE id = $1`, [s.id]);
    await dropPushDevices(m, userId, undefined, s.id);
  }
  return { sessionId, refreshToken: buildRefreshToken(sessionId, secret) };
}

export async function revokeAllSessions(m: EntityManager, userId: string, reason: string, exceptSessionId?: string): Promise<void> {
  await m.query(
    `UPDATE user_sessions SET revoked_at = now(), revoked_reason = $2 WHERE user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [userId, reason.slice(0, 40), exceptSessionId ?? null]);
  await dropPushDevices(m, userId, exceptSessionId);
}

/** A signed-out browser must stop receiving notifications: remove the devices that belong to the ended session(s). */
export async function dropPushDevices(m: EntityManager, userId: string, exceptSessionId?: string, onlySessionId?: string): Promise<void> {
  await m.query(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND ($2::uuid IS NULL OR session_id IS DISTINCT FROM $2::uuid) AND ($3::uuid IS NULL OR session_id = $3::uuid)`,
    [userId, exceptSessionId ?? null, onlySessionId ?? null]);
}
