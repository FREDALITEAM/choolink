import type { NextRequest } from "next/server";
import { getDataSource } from "@/database/data-source";
import { appError, Errors } from "@/lib/errors/errors";
import { ErrorCodes } from "@/lib/errors/errorCodes";
import { verifyAccessToken } from "@/lib/jwt";
import type { Actor, VendorMembership } from "./actor";

interface AuthRow {
  user_id: string;
  status: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  session_id: string;
  role_codes: string[];
  permission_codes: string[];
  memberships: VendorMembership[];
}

/**
 * Rebuilds the caller from the database in ONE round trip: session (not revoked / not expired) + user (not deleted) + active
 * administrator roles and their permissions + vendor memberships. A demotion, deactivation or vendor suspension applies immediately.
 * Throws 401 (no valid session) or 403 (account not active).
 */
export async function loadActor(sessionId: string, userId: string): Promise<Actor> {
  const db = await getDataSource();
  const rows: AuthRow[] = await db.query(
    `SELECT u.id AS user_id, u.status, u.first_name, u.last_name, u.phone, u.email, sess.id AS session_id,
            COALESCE((SELECT array_agg(DISTINCT r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.is_active
                       WHERE ur.user_id = u.id), '{}') AS role_codes,
            COALESCE((SELECT array_agg(DISTINCT p.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.is_active
                        JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
                       WHERE ur.user_id = u.id), '{}') AS permission_codes,
            COALESCE((SELECT json_agg(json_build_object('vendorId', v.id, 'role', vm.role, 'status', v.status, 'name', v.name, 'slug', v.slug) ORDER BY vm.created_at)
                        FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = u.id), '[]'::json) AS memberships
       FROM user_sessions sess
       JOIN users u ON u.id = sess.user_id AND u.deleted_at IS NULL
      WHERE sess.id = $1 AND sess.user_id = $2 AND sess.revoked_at IS NULL AND sess.expires_at > now()`,
    [sessionId, userId]
  );

  if (rows.length === 0) {
    throw appError(ErrorCodes.SESSION_EXPIRED, "This session is no longer valid. Please sign in again.", 401, "session_expired");
  }
  const r = rows[0];
  if (r.status !== "ACTIVE") {
    throw appError(ErrorCodes.ACCOUNT_INACTIVE, "This account is not active", 403, "account_inactive");
  }

  return {
    userId: r.user_id,
    firstName: r.first_name,
    lastName: r.last_name,
    phone: r.phone,
    email: r.email,
    isAdmin: r.role_codes.length > 0,
    roleCodes: r.role_codes,
    permissions: new Set(r.permission_codes),
    memberships: r.memberships,
    sessionId: r.session_id,
  };
}

/** Validates the Bearer token, then loads the caller via loadActor(). */
export async function authenticateRequest(req: NextRequest): Promise<Actor> {
  const header = req.headers.get("authorization");
  if (!header || !/^Bearer\s+\S+$/i.test(header)) throw Errors.unauthorized();

  let payload;
  try {
    payload = verifyAccessToken(header.replace(/^Bearer\s+/i, ""));
  } catch (err) {
    const expired = err instanceof Error && err.name === "TokenExpiredError";
    throw expired
      ? appError(ErrorCodes.TOKEN_EXPIRED, "Your access token has expired", 401, "token_expired")
      : Errors.invalidToken();
  }
  return loadActor(payload.sid, payload.sub);
}

/** Like authenticateRequest, but returns null instead of throwing when no Authorization header is sent (public pages that personalise). */
export async function authenticateOptional(req: NextRequest): Promise<Actor | null> {
  if (!req.headers.get("authorization")) return null;
  try {
    return await authenticateRequest(req);
  } catch {
    return null;
  }
}
