import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { rowsOf } from "@/lib/money/money";
import type { Actor } from "./actor";
import { RoleCode } from "./permissions";

export interface SuperAdmin { id: string; email: string | null; name: string }

/** Active accounts that hold the super administrator role right now. */
export async function activeSuperAdmins(m?: Pick<EntityManager, "query">): Promise<SuperAdmin[]> {
  const run = m ?? (await getDataSource());
  return rowsOf<{ id: string; email: string | null; first_name: string; last_name: string }>(await run.query(
    `SELECT DISTINCT u.id, u.email, u.first_name, u.last_name FROM users u
       JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = $1
      WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL ORDER BY u.id`, [RoleCode.SUPER_ADMIN]))
    .map((u) => ({ id: u.id, email: u.email, name: `${u.first_name} ${u.last_name}`.trim() }));
}

export const isSuperAdmin = (actor: Pick<Actor, "roleCodes">) => actor.roleCodes.includes(RoleCode.SUPER_ADMIN);
