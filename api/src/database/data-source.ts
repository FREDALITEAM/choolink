import "reflect-metadata";
import { DataSource, type DataSourceOptions } from "typeorm";

/**
 * Runtime data access for the API.
 * - Use the POOLED Neon connection string at runtime; migrations use the DIRECT string
 *   (see database/cli-data-source.ts).
 * - synchronize is always false: schema changes happen only through migrations.
 * - uuidExtension 'pgcrypto' => gen_random_uuid(), not uuid-ossp.
 * - Note: no `options=-c timezone=UTC` startup parameter: Neon's pooler (PgBouncer) rejects it.
 *   All instants are `timestamptz`, so the session time zone does not affect stored values.
 */
export function buildOptions(): DataSourceOptions {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  return {
    type: "postgres",
    url,
    ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: true },
    // ChooLink services talk to PostgreSQL with explicit SQL (as MaxExeat's billing and payment modules do), so no entity classes are
    // registered. TypeORM still provides the pool, transactions, error types and the migration runner.
    entities: [],
    synchronize: false,
    migrationsRun: false,
    uuidExtension: "pgcrypto",
    // Query logging prints bound values (phone numbers, names), so it is never allowed in production.
    logging: process.env.TYPEORM_LOGGING === "true" && process.env.NODE_ENV !== "production" ? ["error", "warn", "query"] : process.env.NODE_ENV === "production" ? ["warn"] : ["error"],
    // Short timeouts: fail fast instead of hanging a request when the database is unreachable.
    poolSize: Number(process.env.DB_POOL_SIZE) || 10,
    extra: {
      connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 30_000,
    },
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __appDataSource: DataSource | undefined;
  // eslint-disable-next-line no-var
  var __appDataSourceInitPromise: Promise<DataSource> | undefined;
}

/**
 * Cached DataSource for the running app. The singleton lives on globalThis so it survives hot
 * reloads (dev) and is reused across requests; concurrent callers share one in-flight initialisation.
 */
export async function getDataSource(): Promise<DataSource> {
  if (globalThis.__appDataSource?.isInitialized) return globalThis.__appDataSource;

  if (!globalThis.__appDataSourceInitPromise) {
    const ds = globalThis.__appDataSource ?? new DataSource(buildOptions());
    globalThis.__appDataSource = ds;
    globalThis.__appDataSourceInitPromise = ds.initialize().catch((err) => {
      globalThis.__appDataSourceInitPromise = undefined; // let the next call retry
      globalThis.__appDataSource = undefined;
      throw err;
    });
  }
  return globalThis.__appDataSourceInitPromise;
}
