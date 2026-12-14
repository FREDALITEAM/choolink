import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import { RoleCode } from "@/lib/auth/permissions";
import { EmailService } from "./email.service";
import type { Actor } from "@/lib/auth/actor";

type Notice = Parameters<typeof EmailService.sendNotice>[1];

/**
 * E-mail every active super administrator about a sensitive action (a money setting changed, a vendor's debt forgiven, a repayment
 * recorded by hand). E-mail only, by design. It never throws and never blocks the action it reports on: call it AFTER the commit.
 * The administrator who did it is named in the message, and is e-mailed too (so a hijacked account is noticed by its owner as well).
 */
export async function emailSuperAdmins(p: Notice): Promise<number> {
  try {
    const db = await getDataSource();
    const rows = rowsOf<{ email: string }>(await db.query(
      `SELECT DISTINCT u.email FROM users u
         JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = $1
        WHERE u.status = 'ACTIVE' AND u.email IS NOT NULL`, [RoleCode.SUPER_ADMIN]));
    let sent = 0;
    for (const r of rows) if (await EmailService.sendNotice(r.email, { footer: "You get this because you are a super administrator on ChooLink.", ...p })) sent += 1;
    return sent;
  } catch (e) {
    console.error("super admin e-mail failed", e instanceof Error ? e.message : e);
    return 0;
  }
}

export const actorLabel = (a: Pick<Actor, "firstName" | "lastName" | "email">) => `${a.firstName} ${a.lastName}${a.email ? ` (${a.email})` : ""}`.trim();
