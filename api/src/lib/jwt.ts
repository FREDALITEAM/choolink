import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "@/config/env";

export interface AccessTokenPayload {
  sub: string;   // user id
  sid: string;   // session id (user_sessions.id) – lets the server revoke access instantly
  type: "access";
}

/**
 * Access tokens are short-lived JWTs that carry ONLY identity (user + session).
 * Roles, permissions, vendor memberships and user status are always re-read from the
 * database on every request (see lib/auth/authenticate.ts), so a demotion,
 * deactivation or vendor suspension takes effect immediately.
 * Refresh tokens are NOT JWTs: they are opaque random values stored hashed in user_sessions.
 */
export function signAccessToken(userId: string, sessionId: string): string {
  const payload: AccessTokenPayload = { sub: userId, sid: sessionId, type: "access" };
  return jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessExpires,
    algorithm: "HS256",
  } as SignOptions);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.jwtAccessSecret, { algorithms: ["HS256"] }) as Partial<AccessTokenPayload>;
  if (decoded.type !== "access" || !decoded.sub || !decoded.sid) throw new Error("WRONG_TOKEN_TYPE");
  return decoded as AccessTokenPayload;
}

/** Access-token lifetime in seconds, for the `expiresIn` field returned to clients. */
export function accessTokenTtlSeconds(): number {
  const raw = env.jwtAccessExpires;
  const m = /^(\d+)\s*([smhd])?$/.exec(raw);
  if (!m) return 900;
  const n = Number(m[1]);
  switch (m[2]) {
    case "m": return n * 60;
    case "h": return n * 3600;
    case "d": return n * 86400;
    default: return n;
  }
}
