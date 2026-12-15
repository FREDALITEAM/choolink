import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";

/**
 * How a vendor's rating is shown publicly. The two settings are read at the start of every request that lists vendors or meals
 * (refreshRatingPolicy), so cards, storefronts and searches all follow `reviews.enabled` and `reviews.min_to_show` without each
 * caller threading them through. Until refreshed the safe default applies: shown only from 3 reviews.
 */
let policy = { enabled: true, min: 3 };

export async function refreshRatingPolicy() {
  try {
    policy = { enabled: (await PlatformSettingService.value("reviews.enabled")) === true, min: Number(await PlatformSettingService.value("reviews.min_to_show")) };
  } catch { /* keep the previous policy */ }
  return policy;
}

/** { average (one decimal), count } once there are enough visible reviews; null otherwise (and always null while reviews are switched off). */
export function ratingDto(count: number | null | undefined, sum: number | null | undefined): { average: number; count: number } | null {
  const c = Number(count ?? 0), s = Number(sum ?? 0);
  if (!policy.enabled || c <= 0 || c < policy.min) return null;
  return { average: Math.round((s / c) * 10) / 10, count: c };
}
