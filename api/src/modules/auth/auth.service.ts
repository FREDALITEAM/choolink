import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { signAccessToken, accessTokenTtlSeconds } from "@/lib/jwt";
import { burnPasswordCheck, hashPassword, randomToken, safeEqualHex, sha256Hex, verifyPassword } from "@/lib/security/crypto";
import { assertStrongPassword } from "@/lib/security/passwordPolicy";
import { loadActor } from "@/lib/auth/authenticate";
import type { Actor, RequestMeta } from "@/lib/auth/actor";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { rowsOf } from "@/lib/money/money";
import { checkRateLimit } from "@/lib/rateLimit/inMemoryRateLimiter";
import { EmailService } from "@/lib/email/email.service";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { dispatchAfterCommit } from "@/lib/notifications/notify";
import { decryptField, encryptField } from "@/lib/security/fieldCrypto";
import { buildRefreshToken, createSession, dropPushDevices, parseRefreshToken, revokeAllSessions } from "./session.service";
import { OtpService, invalidCode } from "./otp.service";

const GENERIC_THROTTLE = "Too many sign-in attempts. Please try again later.";

interface UserRow {
  id: string; first_name: string; last_name: string; phone: string | null; phone_verified_at: Date | null; email: string | null; email_verified_at: Date | null;
  password_hash: string | null; status: string; community_display_name: string | null; avatar_key: string | null; owner_logo_key: string | null;
  locked_until: Date | null; created_at: Date;
}
// A vendor owner has no personal photo: the store logo is their profile picture (one image per vendor keeps storage small).
const USER_COLS = `id, first_name, last_name, phone, phone_verified_at, email, email_verified_at, password_hash, status, community_display_name, avatar_key, locked_until, created_at,
  (SELECT v.logo_key FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = users.id AND vm.role = 'OWNER' ORDER BY vm.created_at LIMIT 1) AS owner_logo_key`;

const isOwner = (actor: Actor) => actor.memberships.some((x) => x.role === "OWNER");
export const maskPhone = (p: string) => `${p.slice(0, 6)}••••${p.slice(-3)}`;

/** The signed-in person as the app sees them: profile, admin roles/permissions and vendor workspaces. */
export async function buildProfile(actor: Actor) {
  const db = await getDataSource();
  const u = rowsOf<UserRow>(await db.query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [actor.userId]))[0];
  return {
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    phone: u.phone,
    phoneVerified: !!u.phone_verified_at,
    email: u.email,
    emailVerified: !!u.email && !!u.email_verified_at,
    communityDisplayName: u.community_display_name,
    avatarUrl: resolveImageUrl(isOwner(actor) ? u.owner_logo_key : u.avatar_key),
    avatarIsStoreLogo: isOwner(actor),
    createdAt: u.created_at,
    isAdmin: actor.isAdmin,
    roles: [...actor.roleCodes],
    permissions: [...actor.permissions].sort(),
    vendors: actor.memberships.map((v) => ({ id: v.vendorId, name: v.name, slug: v.slug, role: v.role, status: v.status })),
  };
}

async function issueTokens(userId: string, sessionId: string, refreshToken: string) {
  const actor = await loadActor(sessionId, userId);
  return {
    accessToken: signAccessToken(userId, sessionId),
    refreshToken,
    tokenType: "Bearer" as const,
    expiresIn: accessTokenTtlSeconds(),
    user: await buildProfile(actor),
  };
}

async function findByPhone(phone: string): Promise<UserRow | null> {
  const db = await getDataSource();
  return rowsOf<UserRow>(await db.query(`SELECT ${USER_COLS} FROM users WHERE phone = $1 AND deleted_at IS NULL`, [phone]))[0] ?? null;
}

/** How long the token that was just replaced is still accepted (parallel refreshes from one app). Short on purpose. */
const REFRESH_GRACE_SECONDS = 60;

export const AuthService = {
  /**
   * Customer sign-up: phone + password (+ optional email). The account stays PENDING_VERIFICATION until the SMS code is entered.
   * Registering again with a phone that is still unverified replaces the details and sends a new code (people often retry).
   */
  async register(input: { firstName: string; lastName: string; phone: string; email?: string | null; password: string }, meta: RequestMeta) {
    assertStrongPassword(input.password);
    const db = await getDataSource();
    const existing = await findByPhone(input.phone);
    if (existing && existing.status !== "PENDING_VERIFICATION") {
      throw appError(ErrorCodes.PHONE_TAKEN, "An account with this phone number already exists. Sign in or reset your password.", 409, "phone_taken");
    }
    if (input.email) {
      // Only a PROVEN e-mail blocks a new sign-up. An address someone typed but never confirmed can be claimed by its real owner.
      const taken = rowsOf<{ id: string }>(await db.query(
        `SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL AND email_verified_at IS NOT NULL AND id IS DISTINCT FROM $2::uuid`, [input.email, existing?.id ?? null]));
      if (taken.length) throw appError(ErrorCodes.EMAIL_TAKEN, "This email address is already used by another account.", 409, "email_taken");
    }
    const hash = await hashPassword(input.password);
    const result = await db.transaction(async (m) => {
      if (input.email) {
        await m.query(`UPDATE users SET email = NULL, email_verified_at = NULL WHERE email = $1 AND email_verified_at IS NULL AND deleted_at IS NULL AND phone IS NOT NULL
                         AND id IS DISTINCT FROM $2::uuid`, [input.email, existing?.id ?? null]);
      }
      let userId: string;
      if (existing) {
        userId = existing.id;
        await m.query(`UPDATE users SET first_name = $2, last_name = $3, email = $4, email_verified_at = NULL, password_hash = $5 WHERE id = $1`,
          [userId, input.firstName, input.lastName, input.email ?? null, hash]);
      } else {
        userId = rowsOf<{ id: string }>(await m.query(
          `INSERT INTO users (first_name, last_name, phone, email, password_hash, status) VALUES ($1,$2,$3,$4,$5,'PENDING_VERIFICATION') RETURNING id`,
          [input.firstName, input.lastName, input.phone, input.email ?? null, hash]))[0].id;
        await writeAuditLog({ actorUserId: userId, category: AuditCategory.AUTHENTICATION, action: AuditAction.REGISTERED, entityType: "users", entityId: userId, meta }, m);
      }
      const timing = await OtpService.issue(m, userId, "PHONE_VERIFY", input.phone);
      return { phone: maskPhone(input.phone), ...timing };
    });
    dispatchAfterCommit();
    return result;
  },

  /** Confirms the phone with the SMS code, activates the account and signs the person in. */
  async verifyPhone(phone: string, code: string, meta: RequestMeta) {
    const user = await findByPhone(phone);
    if (!user || user.status !== "PENDING_VERIFICATION") throw invalidCode("This code is not valid. Ask for a new one.");
    const res = await OtpService.check(user.id, "PHONE_VERIFY", code);
    if (!res.ok) throw invalidCode(res.message);
    const db = await getDataSource();
    const session = await db.transaction(async (m) => {
      await m.query(`UPDATE users SET status = 'ACTIVE', phone_verified_at = now(), last_login_at = now() WHERE id = $1 AND status = 'PENDING_VERIFICATION'`, [user.id]);
      await writeAuditLog({ actorUserId: user.id, category: AuditCategory.AUTHENTICATION, action: AuditAction.PHONE_VERIFIED, entityType: "users", entityId: user.id, meta }, m);
      return createSession(m, user.id, meta);
    });
    if (user.email && !user.email_verified_at) await this.sendEmailVerification(user.id).catch(() => undefined);
    return issueTokens(user.id, session.sessionId, session.refreshToken);
  },

  /**
   * E-mails a one-time link proving the person owns their address (valid 48 hours). The address is used to sign in, and for security
   * notices, only once proven. At most one e-mail a minute per account.
   */
  async sendEmailVerification(userId: string): Promise<{ sent: boolean; email: string | null }> {
    const db = await getDataSource();
    const u = rowsOf<{ email: string | null; email_verified_at: Date | null; first_name: string }>(await db.query(
      `SELECT email, email_verified_at, first_name FROM users WHERE id = $1 AND deleted_at IS NULL`, [userId]))[0];
    if (!u?.email || u.email_verified_at) return { sent: false, email: u?.email ?? null };
    const recent = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM email_verifications WHERE user_id = $1 AND created_at > now() - interval '60 seconds'`, [userId]))[0].n;
    if (recent) throw appError(ErrorCodes.CODE_RESEND_TOO_SOON, "We just sent you a link. Please wait a minute before asking again.", 429, "code_resend_too_soon");
    const token = randomToken(32);
    await db.query(`INSERT INTO email_verifications (user_id, email, token_hash, expires_at) VALUES ($1,$2,$3, now() + interval '48 hours')`, [userId, u.email, sha256Hex(token)]);
    await EmailService.sendNotice(u.email, { subject: "Confirm your e-mail for ChooLink", title: "Confirm your e-mail address",
      intro: `Hi ${u.first_name}, tap the button to confirm this is your e-mail address. After that you can also sign in with it. The link works for 48 hours.`,
      actionLabel: "Confirm my e-mail", actionUrl: `${env.frontendUrl}/verify-email?token=${encodeURIComponent(token)}`,
      footer: "If you did not create a ChooLink account, ignore this e-mail; the address will not be used." });
    return { sent: true, email: u.email };
  },

  /** The link from that e-mail. Valid only while the account still has the same address and nobody else proved it first. */
  async verifyEmail(token: string) {
    const db = await getDataSource();
    return db.transaction(async (m) => {
      const t = rowsOf<{ id: string; user_id: string; email: string }>(await m.query(
        `SELECT id, user_id, email FROM email_verifications WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`, [sha256Hex(token)]))[0];
      if (!t) throw Errors.invalidToken("This link is invalid or has expired. Ask for a new one from your account page.");
      const u = rowsOf<{ id: string }>(await m.query(`SELECT id FROM users WHERE id = $1 AND email = $2 AND deleted_at IS NULL FOR UPDATE`, [t.user_id, t.email]))[0];
      if (!u) throw Errors.invalidToken("This link is for an e-mail address that is no longer on the account.");
      await m.query(`UPDATE email_verifications SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`, [t.user_id]);
      await m.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [t.user_id]);
      await writeAuditLog({ actorUserId: t.user_id, category: AuditCategory.SECURITY, action: AuditAction.EMAIL_VERIFIED, entityType: "users", entityId: t.user_id }, m);
      return { verified: true, email: t.email };
    });
  },

  /** Sends a new code. The answer is the same whether or not the number has an account, so numbers cannot be probed. */
  async resendCode(phone: string, purpose: "PHONE_VERIFY" | "PASSWORD_RESET") {
    const user = await findByPhone(phone);
    const eligible = user && (purpose === "PHONE_VERIFY" ? user.status === "PENDING_VERIFICATION" : user.status === "ACTIVE");
    if (!eligible) return { phone: maskPhone(phone), codeExpiresInSeconds: env.otpTtlMinutes * 60, resendAfterSeconds: env.otpResendSeconds };
    const db = await getDataSource();
    const timing = await db.transaction((m) => OtpService.issue(m, user.id, purpose, phone));
    dispatchAfterCommit();
    return { phone: maskPhone(phone), ...timing };
  },

  /** Sign-in with a phone number or an email address. Lock-out after repeated wrong passwords (shared across servers via the database). */
  async login(identifier: { phone?: string; email?: string }, password: string, meta: RequestMeta) {
    const db = await getDataSource();
    const user = identifier.phone
      ? await findByPhone(identifier.phone)
      : rowsOf<UserRow>(await db.query(`SELECT ${USER_COLS} FROM users WHERE email = $1 AND email_verified_at IS NOT NULL AND deleted_at IS NULL`, [identifier.email]))[0] ?? null;
    const key = identifier.phone ?? identifier.email ?? "";

    if (!user || !user.password_hash) {
      await burnPasswordCheck(password);
      const ghost = checkRateLimit(`login-ghost:${key}`, env.maxFailedLogins, env.lockoutMinutes * 60_000);
      if (!ghost.allowed) throw Errors.tooManyRequests(ghost.retryAfterMs / 1000, GENERIC_THROTTLE);
      throw invalidCredentials();
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await burnPasswordCheck(password);
      throw Errors.tooManyRequests((new Date(user.locked_until).getTime() - Date.now()) / 1000, GENERIC_THROTTLE);
    }
    if (!(await verifyPassword(password, user.password_hash))) {
      const max = env.maxFailedLogins, minutes = env.lockoutMinutes;
      const next = `(CASE WHEN last_failed_login_at IS NULL OR last_failed_login_at <= now() - interval '${minutes} minutes' THEN 1 ELSE failed_login_count + 1 END)`;
      await db.query(
        `UPDATE users SET failed_login_count = ${next},
           locked_until = CASE WHEN ${next} >= ${max} THEN now() + interval '${minutes} minutes' WHEN locked_until > now() THEN locked_until ELSE NULL END,
           last_failed_login_at = now() WHERE id = $1`, [user.id]);
      await writeAuditLog({ actorUserId: user.id, category: AuditCategory.AUTHENTICATION, action: AuditAction.LOGIN_FAILED, entityType: "users", entityId: user.id, meta });
      throw invalidCredentials();
    }
    // The password is right: now it is safe to say why the person cannot sign in.
    if (user.status === "PENDING_VERIFICATION") {
      throw appError(ErrorCodes.PHONE_NOT_VERIFIED, "Confirm your phone number first. We can send you a new code.", 403, "phone_not_verified");
    }
    if (user.status !== "ACTIVE") {
      throw appError(ErrorCodes.ACCOUNT_INACTIVE, "This account has been deactivated. Please contact ChooLink support.", 403, "account_inactive");
    }
    const session = await db.transaction(async (m) => {
      await m.query(`UPDATE users SET failed_login_count = 0, locked_until = NULL, last_failed_login_at = NULL, last_login_at = now() WHERE id = $1`, [user.id]);
      const s = await createSession(m, user.id, meta);
      await writeAuditLog({ actorUserId: user.id, category: AuditCategory.AUTHENTICATION, action: AuditAction.LOGIN_SUCCESS, entityType: "users", entityId: user.id, meta }, m);
      return s;
    });
    return issueTokens(user.id, session.sessionId, session.refreshToken);
  },

  async refresh(refreshToken: string, meta: RequestMeta) {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) throw Errors.invalidToken("Invalid refresh token");
    const db = await getDataSource();
    return db.transaction(async (m) => {
      // FOR UPDATE serialises refreshes of one session: a parallel refresh waits here, then sees the rotation the first one made.
      const s = rowsOf<{ id: string; user_id: string; refresh_token_hash: string; expires_at: Date; previous_refresh_token_hash: string | null;
        in_grace: boolean; refresh_secret_enc: string | null }>(await m.query(
        `SELECT id, user_id, refresh_token_hash, expires_at, previous_refresh_token_hash, refresh_secret_enc,
                (rotated_at IS NOT NULL AND rotated_at > now() - make_interval(secs => $2)) AS in_grace
           FROM user_sessions WHERE id = $1 AND revoked_at IS NULL FOR UPDATE`, [parsed.sessionId, REFRESH_GRACE_SECONDS]))[0];
      if (!s || new Date(s.expires_at) <= new Date()) throw appError(ErrorCodes.SESSION_EXPIRED, "Your session has expired. Please sign in again.", 401, "session_expired");
      const presented = sha256Hex(parsed.secret);
      const tokens = (secret: string) => ({
        accessToken: signAccessToken(s.user_id, s.id),
        refreshToken: buildRefreshToken(s.id, secret),
        tokenType: "Bearer" as const,
        expiresIn: accessTokenTtlSeconds(),
      });

      if (!safeEqualHex(s.refresh_token_hash, presented)) {
        // The token that was replaced a moment ago: a parallel request of the same app, not a thief. Give it the same new token.
        if (s.in_grace && s.previous_refresh_token_hash && s.refresh_secret_enc && safeEqualHex(s.previous_refresh_token_hash, presented)) {
          let current: string | null = null;
          try { current = decryptField(s.refresh_secret_enc); } catch { current = null; }
          if (current && safeEqualHex(s.refresh_token_hash, sha256Hex(current))) {
            await loadActor(s.id, s.user_id);
            await m.query(`UPDATE user_sessions SET last_used_at = now() WHERE id = $1`, [s.id]);
            return tokens(current);
          }
        }
        // Any other mismatch: a rotated (already used) token was replayed. Assume theft and kill the whole session.
        await m.query(`UPDATE user_sessions SET revoked_at = now(), revoked_reason = 'REFRESH_TOKEN_REUSE' WHERE id = $1`, [s.id]);
        await dropPushDevices(m, s.user_id, undefined, s.id);
        await writeAuditLog({ actorUserId: s.user_id, category: AuditCategory.SECURITY, action: AuditAction.SESSION_REUSE_DETECTED, entityType: "user_sessions", entityId: s.id, meta }, m);
        throw Errors.invalidToken("Invalid refresh token");
      }
      await loadActor(s.id, s.user_id); // re-validates the account before issuing anything new
      const secret = randomToken(32);
      await m.query(
        `UPDATE user_sessions SET previous_refresh_token_hash = refresh_token_hash, rotated_at = now(), refresh_token_hash = $2, refresh_secret_enc = $3, last_used_at = now()
          WHERE id = $1`, [s.id, sha256Hex(secret), encryptField(secret)]);
      return tokens(secret);
    });
  },

  async logout(actor: Actor, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await m.query(`UPDATE user_sessions SET revoked_at = now(), revoked_reason = 'LOGOUT' WHERE id = $1 AND revoked_at IS NULL`, [actor.sessionId]);
      await dropPushDevices(m, actor.userId, undefined, actor.sessionId);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.AUTHENTICATION, action: AuditAction.LOGOUT, entityType: "user_sessions", entityId: actor.sessionId, meta }, m);
    });
  },

  async logoutAll(actor: Actor, meta: RequestMeta) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await revokeAllSessions(m, actor.userId, "LOGOUT_ALL");
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.AUTHENTICATION, action: AuditAction.LOGOUT_ALL, entityType: "users", entityId: actor.userId, meta }, m);
    });
  },

  async me(actor: Actor) { return buildProfile(actor); },

  async listSessions(actor: Actor) {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT id, user_agent, ip_address, last_used_at, created_at, expires_at FROM user_sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_used_at DESC`, [actor.userId])) as
      { id: string; user_agent: string | null; ip_address: string | null; last_used_at: Date; created_at: Date; expires_at: Date }[];
    return rows.map((r) => ({ id: r.id, userAgent: r.user_agent, ipAddress: r.ip_address, lastUsedAt: r.last_used_at, createdAt: r.created_at, expiresAt: r.expires_at, current: r.id === actor.sessionId }));
  },

  async revokeSession(actor: Actor, sessionId: string) {
    const db = await getDataSource();
    await db.transaction(async (m) => {
      const res = rowsOf<{ id: string }>(await m.query(
        `UPDATE user_sessions SET revoked_at = now(), revoked_reason = 'REVOKED_BY_USER' WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id`, [sessionId, actor.userId]));
      if (!res.length) throw Errors.notFound("Session");
      await dropPushDevices(m, actor.userId, undefined, sessionId);
    });
  },

  async changePassword(actor: Actor, currentPassword: string, newPassword: string, meta: RequestMeta) {
    const db = await getDataSource();
    const u = rowsOf<UserRow>(await db.query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [actor.userId]))[0];
    if (!u.password_hash || !(await verifyPassword(currentPassword, u.password_hash))) {
      throw Errors.validation([{ field: "currentPassword", message: "Current password is incorrect" }]);
    }
    assertStrongPassword(newPassword, "newPassword", actor.isAdmin ? "strong" : "standard");
    const hash = await hashPassword(newPassword);
    await db.transaction(async (m) => {
      await m.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [actor.userId, hash]);
      await revokeAllSessions(m, actor.userId, "PASSWORD_CHANGED", actor.sessionId);
      await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.SECURITY, action: AuditAction.PASSWORD_CHANGED, entityType: "users", entityId: actor.userId, meta }, m);
    });
    if (u.email_verified_at) void EmailService.sendPasswordChanged(u.email, { firstName: u.first_name });
  },

  /** Always answers the same way. An active account gets an SMS code. */
  async forgotPassword(phone: string) {
    return this.resendCode(phone, "PASSWORD_RESET");
  },

  async resetPassword(phone: string, code: string, newPassword: string, meta: RequestMeta) {
    const user = await findByPhone(phone);
    if (!user || user.status !== "ACTIVE") throw invalidCode("This code is not valid. Ask for a new one.");
    assertStrongPassword(newPassword, "newPassword");
    const res = await OtpService.check(user.id, "PASSWORD_RESET", code);
    if (!res.ok) throw invalidCode(res.message);
    const hash = await hashPassword(newPassword);
    const db = await getDataSource();
    await db.transaction(async (m) => {
      await m.query(`UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL, last_failed_login_at = NULL WHERE id = $1`, [user.id, hash]);
      await revokeAllSessions(m, user.id, "PASSWORD_RESET");
      await writeAuditLog({ actorUserId: user.id, category: AuditCategory.SECURITY, action: AuditAction.PASSWORD_RESET_COMPLETED, entityType: "users", entityId: user.id, meta }, m);
    });
    if (user.email_verified_at) void EmailService.sendPasswordChanged(user.email, { firstName: user.first_name });
  },

  /** Administrator invitation link: shows who it is for before the set-password form. */
  async verifyActivation(token: string) {
    const db = await getDataSource();
    const row = rowsOf<{ first_name: string; email: string; expires_at: Date }>(await db.query(
      `SELECT u.first_name, u.email, t.expires_at FROM user_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1 AND t.purpose = 'ACCOUNT_ACTIVATION' AND t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now()
          AND u.status = 'PENDING_ACTIVATION'`, [sha256Hex(token)]))[0];
    if (!row) throw Errors.invalidToken("This link is invalid or has expired. Ask an administrator to send a new one.");
    const [local, domain] = row.email.split("@");
    return { firstName: row.first_name, email: `${local.slice(0, 2)}•••@${domain}`, expiresAt: row.expires_at };
  },

  async activate(token: string, password: string, meta: RequestMeta) {
    assertStrongPassword(password, "password", "strong");
    const hash = await hashPassword(password);
    const db = await getDataSource();
    const session = await db.transaction(async (m) => {
      const t = rowsOf<{ id: string; user_id: string }>(await m.query(
        `SELECT t.id, t.user_id FROM user_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = $1 AND t.purpose = 'ACCOUNT_ACTIVATION' AND t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now()
            AND u.status = 'PENDING_ACTIVATION' FOR UPDATE OF t`, [sha256Hex(token)]))[0];
      if (!t) throw Errors.invalidToken("This link is invalid or has expired. Ask an administrator to send a new one.");
      await m.query(`UPDATE user_tokens SET used_at = now() WHERE id = $1`, [t.id]);
      await m.query(`UPDATE users SET password_hash = $2, status = 'ACTIVE', email_verified_at = COALESCE(email_verified_at, now()), last_login_at = now() WHERE id = $1`, [t.user_id, hash]);
      await writeAuditLog({ actorUserId: t.user_id, category: AuditCategory.AUTHENTICATION, action: AuditAction.ACCOUNT_ACTIVATED, entityType: "users", entityId: t.user_id, meta }, m);
      return { userId: t.user_id, ...(await createSession(m, t.user_id, meta)) };
    });
    return issueTokens(session.userId, session.sessionId, session.refreshToken);
  },
};

function invalidCredentials() {
  return appError(ErrorCodes.INVALID_CREDENTIALS, "Incorrect phone number, email or password", 401, "invalid_credentials");
}
