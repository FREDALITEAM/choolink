import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { describeOpening, nextOpening } from "@/lib/format/hours";

export type StoreLabel = { text: string; tone: "success" | "warning" | "danger" | "neutral" };

/**
 * The header label for the store, from the API's own answer (`availability`, worked out by storeState() in the backend).
 * The clock is only used to say when the hours open again.
 */
export function storeLabel(vendor: PrivateVendorDto, now: number | null): StoreLabel {
  switch (vendor.availability) {
    case "OPEN":
      return { text: "Open · Accepting orders", tone: "success" };
    case "PAUSED":
      return { text: "Paused", tone: "warning" };
    case "CLOSED_BY_VENDOR":
      return { text: "Closed", tone: "danger" };
    case "OUTSIDE_HOURS": {
      const next = now === null ? null : nextOpening(vendor.hours, new Date(now));
      return { text: next ? `Closed · ${describeOpening(next)}` : "Closed", tone: "danger" };
    }
    case "NOT_VERIFIED":
      return { text: "Not live yet", tone: "neutral" };
  }
}
