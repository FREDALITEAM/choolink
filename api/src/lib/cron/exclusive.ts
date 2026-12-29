import { getDataSource } from "@/database/data-source";

/**
 * One run of a named background job at a time across all instances (PostgreSQL advisory lock). Returns `{ skipped }` when another run
 * holds the lock. Used by the cron endpoint and by work that is started right after a request (so the two never overlap).
 */
export async function exclusively<T extends Record<string, unknown>>(job: string, fn: () => Promise<T>): Promise<T | { skipped: string }> {
  const db = await getDataSource();
  const qr = db.createQueryRunner();
  await qr.connect();
  try {
    await qr.startTransaction();
    const got = (await qr.query(`SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok`, [`cron:${job}`])) as { ok: boolean }[];
    if (!got[0]?.ok) { await qr.rollbackTransaction(); return { skipped: "previous run still in progress" }; }
    try { return await fn(); }
    finally { await qr.rollbackTransaction().catch(() => undefined); }
  } finally { await qr.release(); }
}
