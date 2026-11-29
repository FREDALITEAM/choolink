import "reflect-metadata";
import "dotenv/config";
import path from "path";
import { DataSource } from "typeorm";
import { buildOptions } from "./data-source";

/**
 * DataSource used ONLY by the TypeORM CLI and seed scripts (migration:generate/run/revert, seeds).
 * Point DATABASE_URL at the DIRECT (non-pooled) Neon connection when running migrations.
 */
const cliDataSource = new DataSource({
  ...buildOptions(),
  migrations: [path.join(process.cwd(), "src", "migrations", "*.{ts,js}")],
});

export default cliDataSource;
