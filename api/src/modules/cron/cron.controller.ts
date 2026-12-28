import { respond } from "@/lib/http/response";
import { Errors } from "@/lib/errors/errors";
import { assertCronAuthorized } from "@/lib/cron/cronAuth";
import type { PublicContext } from "@/middleware/routes";
import { CronService, JOB_NAMES, type JobName } from "./cron.service";

export const CronController = {
  async tick(ctx: PublicContext) {
    assertCronAuthorized(ctx.req);
    return respond.ok(await CronService.runAll(), "Jobs executed");
  },
  async job(ctx: PublicContext) {
    assertCronAuthorized(ctx.req);
    const name = ctx.params.job as JobName;
    if (!JOB_NAMES.includes(name)) throw Errors.notFound("Job");
    return respond.ok(await CronService.run(name, { force: true }), `Job ${name} executed`);
  },
};
