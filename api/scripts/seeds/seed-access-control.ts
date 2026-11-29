import type { DataSource, EntityManager } from "typeorm";
import { PERMISSION_CATALOG, ROLE_CATALOG } from "../../src/lib/auth/permissions";

/**
 * Idempotent. Upserts every permission and system role from src/lib/auth/permissions.ts and makes each system role's
 * permissions match the catalogue exactly (so adding a permission to a role in code reaches existing databases).
 */
export async function seedAccessControl(ds: DataSource | EntityManager): Promise<void> {
  const run = async (m: EntityManager) => {
    let order = 0;
    for (const p of PERMISSION_CATALOG) {
      await m.query(
        `INSERT INTO permissions (code, name, group_key, group_label, group_order, sort_order) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, group_key = EXCLUDED.group_key, group_label = EXCLUDED.group_label,
                                          group_order = EXCLUDED.group_order, sort_order = EXCLUDED.sort_order`,
        [p.code, p.name, p.group, p.groupLabel, p.groupOrder, order++]);
    }
    for (const r of ROLE_CATALOG) {
      const role = (await m.query(
        `INSERT INTO roles (code, name, description, is_system) VALUES ($1,$2,$3,true)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description RETURNING id`,
        [r.code, r.name, r.description])) as { id: string }[];
      await m.query(`DELETE FROM role_permissions WHERE role_id = $1 AND permission_id NOT IN (SELECT id FROM permissions WHERE code = ANY($2::text[]))`, [role[0].id, r.permissions]);
      await m.query(
        `INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = ANY($2::text[]) ON CONFLICT DO NOTHING`,
        [role[0].id, r.permissions]);
    }
  };
  if ("transaction" in ds && "createQueryRunner" in ds) await (ds as DataSource).transaction(run);
  else await run(ds as EntityManager);
}

/** Starter food categories (only inserted when missing; administrators can rename or hide them later). */
export const DEFAULT_CATEGORIES: [string, string][] = [
  ["Rice dishes", "rice-dishes"],
  ["Local dishes", "local-dishes"],
  ["Soups & stews", "soups-stews"],
  ["Grills & chops", "grills-chops"],
  ["Fast food", "fast-food"],
  ["Breakfast", "breakfast"],
  ["Snacks & pastries", "snacks-pastries"],
  ["Drinks", "drinks"],
];

export async function seedCategories(ds: DataSource): Promise<void> {
  let i = 0;
  for (const [name, slug] of DEFAULT_CATEGORIES) {
    await ds.query(`INSERT INTO categories (name, slug, sort_order) VALUES ($1,$2,$3) ON CONFLICT (slug) DO NOTHING`, [name, slug, (i += 10)]);
  }
}
