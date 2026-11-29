import { env } from "@/config/env";
import { respond } from "@/lib/http/response";
import { GHANA_REGIONS } from "@/lib/geo/ghana";
import { PushService } from "@/lib/push/push.service";
import { paymentsConfigured } from "@/modules/vendor/vendor.service";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import type { PublicContext } from "@/middleware/routes";

/** Everything the web app needs before sign-in: names, public settings, which features can work right now. */
export const ConfigController = {
  async get(ctx: PublicContext) {
    void ctx;
    const settings = await PlatformSettingService.publicValues();
    return respond.ok({
      appName: env.appName,
      currency: { code: "GHS", symbol: "GH₵", minorUnit: "pesewa" },
      timezone: "Africa/Accra",
      regions: GHANA_REGIONS,
      payments: { available: paymentsConfigured(), provider: "paystack" },
      push: { publicKey: PushService.publicKey(), canDeliver: PushService.canDeliver() },
      settings,
    });
  },
};
