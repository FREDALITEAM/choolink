import type { EntityManager } from "typeorm";
import { getDataSource } from "@/database/data-source";
import { getStorageAdapter } from "./getStorageAdapter";

/**
 * Permanent erasure of stored files. `queueStorageDelete` records the keys INSIDE the caller's transaction (so the database change and the
 * promise to erase are saved together); `flushStorageDeletes` then removes the real objects and forgets each key only once the storage
 * service confirmed. Failures are retried later with a growing delay (the daily purge also calls it), so nothing is left behind for good.
 */
export async function queueStorageDelete(m: EntityManager, keys: (string | null | undefined)[], reason: string): Promise<void> {
  const clean = [...new Set(keys.filter((k): k is string => !!k && k.trim().length > 0).map((k) => k.trim()))];
  if (!clean.length) return;
  await m.query(
    `INSERT INTO storage_delete_queue (storage_key, reason) SELECT k, $2 FROM unnest($1::text[]) AS k ON CONFLICT (storage_key) DO NOTHING`,
    [clean, reason.slice(0, 60)]);
}

export async function flushStorageDeletes(limit = 100): Promise<{ deleted: number; failed: number; pending: number }> {
  const db = await getDataSource();
  const due = (await db.query(`SELECT id, storage_key, attempts FROM storage_delete_queue WHERE next_attempt_at <= now() ORDER BY id LIMIT $1`, [limit])) as { id: string; storage_key: string; attempts: number }[];
  let deleted = 0, failed = 0;
  for (const row of due) {
    try {
      await getStorageAdapter().delete(row.storage_key); // deleting a file that is already gone is not an error
      await db.query(`DELETE FROM storage_delete_queue WHERE id = $1`, [row.id]);
      deleted += 1;
    } catch (err) {
      failed += 1;
      const wait = Math.min(24 * 60, 5 * 2 ** Math.min(row.attempts, 8)); // minutes: 5, 10, 20 ... up to a day
      await db.query(`UPDATE storage_delete_queue SET attempts = attempts + 1, last_error = $2, next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`,
        [row.id, (err instanceof Error ? err.message : "failed").slice(0, 300), wait]).catch(() => undefined);
    }
  }
  const pending = Number(((await db.query(`SELECT count(*)::int AS n FROM storage_delete_queue`)) as { n: number }[])[0]?.n ?? 0);
  return { deleted, failed, pending };
}

/** Best-effort immediate attempt after a commit; the queue guarantees the erasure even if this never runs or fails. */
export function flushStorageDeletesSoon(): void {
  void flushStorageDeletes().catch((e) => console.error("storage delete flush failed", e instanceof Error ? e.message : e));
}
