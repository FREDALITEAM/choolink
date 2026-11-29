import { publicRoute } from "@/middleware/routes";
import { getDataSource } from "@/database/data-source";
import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";

/** Liveness + database reachability. Reveals nothing about the system beyond ok / unavailable. */
export const GET = publicRoute({}, async () => {
  try {
    const db = await getDataSource();
    await db.query("SELECT 1");
  } catch (err) {
    console.error("Health check: database check failed:", err instanceof Error ? `${err.name}: ${err.message}` : err);
    throw Errors.unavailable("Database is not reachable");
  }
  return respond.ok({ status: "ok" }, "Healthy");
});
