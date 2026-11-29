import { describeOpening, nextOpening, type HourRangeDto } from "@/lib/format/hours";
import type { AvailabilityReason } from "@/lib/api/types/marketplace";

/**
 * Why a store cannot take an order right now, in words. The API decides (`availability`); we only add when the weekly
 * hours open again, and only when the closure is because of the hours.
 */
export function closedReason(
  availability: AvailabilityReason,
  hours: readonly HourRangeDto[],
  now: number | null,
): string | null {
  switch (availability) {
    case "OPEN":
      return null;
    case "CLOSED_BY_VENDOR":
      return "Closed right now";
    case "PAUSED":
      return "Not taking new orders right now";
    case "NOT_VERIFIED":
      return "Not taking orders";
    case "OUTSIDE_HOURS": {
      const next = now === null ? null : nextOpening(hours, new Date(now));
      return next ? `Closed now · ${describeOpening(next)}` : "Closed now";
    }
  }
}
