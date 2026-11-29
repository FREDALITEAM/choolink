import "reflect-metadata";
import "dotenv/config";
import cliDataSource from "../../src/database/cli-data-source";
import { seedAccessControl, seedCategories } from "./seed-access-control";

/** Idempotent: safe to run on every deployment. Permissions, administrator roles and starter categories. */
cliDataSource
  .initialize()
  .then(async (ds) => {
    await seedAccessControl(ds);
    await seedCategories(ds);
    console.log("Seed complete: permissions, roles, categories");
    await ds.destroy();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
