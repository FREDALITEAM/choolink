import "reflect-metadata";
import "dotenv/config";
import cliDataSource from "../../src/database/cli-data-source";

/**
 *   npm run db:migrate   -> apply all pending migrations (each in its own transaction)
 *   npm run db:revert    -> undo the most recent migration
 *   npm run db:status    -> list migrations and whether they have run
 * Use the DIRECT (non-pooled) Neon connection string in DATABASE_URL when running these.
 */
async function main() {
  const cmd = process.argv[2] ?? "up";
  const ds = await cliDataSource.initialize();
  try {
    if (cmd === "up") {
      const done = await ds.runMigrations({ transaction: "each" });
      console.log(done.length ? `Applied: ${done.map((m) => m.name).join(", ")}` : "Database is up to date.");
    } else if (cmd === "down") {
      await ds.undoLastMigration({ transaction: "each" });
      console.log("Reverted the last migration.");
    } else if (cmd === "status") {
      const pending = await ds.showMigrations();
      console.log(pending ? "There are pending migrations." : "No pending migrations.");
    } else {
      throw new Error(`Unknown command "${cmd}" (use up | down | status)`);
    }
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
