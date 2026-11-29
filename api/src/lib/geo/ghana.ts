import type { Validator } from "@/lib/validation/validator";

/** The 16 regions of Ghana, in the order the web app shows them. These exact spellings are what is stored and returned. */
export const GHANA_REGIONS = [
  "Ahafo", "Ashanti", "Bono", "Bono East", "Central", "Eastern", "Greater Accra", "North East",
  "Northern", "Oti", "Savannah", "Upper East", "Upper West", "Volta", "Western", "Western North",
] as const;
export type GhanaRegion = (typeof GHANA_REGIONS)[number];

const key = (s: string) => s.toLowerCase().replace(/\bregion\b/g, "").replace(/[^a-z]/g, "");
const BY_KEY = new Map<string, GhanaRegion>(GHANA_REGIONS.map((r) => [key(r), r]));

/** Maps what was typed ("greater accra", "Greater-Accra Region", "WESTERN NORTH") to the official spelling, or null when it is not a region. */
export function normalizeRegion(input: string): GhanaRegion | null {
  return BY_KEY.get(key(input)) ?? null;
}

/**
 * GhanaPostGPS digital address: a 2 or 3 letter area code, then 3 or 4 digits, then 4 digits (for example GA-184-5432).
 * Spaces, missing hyphens and lower case are accepted and cleaned up.
 */
export function normalizeDigitalAddress(input: string): string | null {
  const m = /^([A-Za-z]{2,3})[-\s]?(\d{3,4})[-\s]?(\d{4})$/.exec(input.trim());
  return m ? `${m[1].toUpperCase()}-${m[2]}-${m[3]}` : null;
}

export interface Location { region?: string | null; town?: string | null; area?: string | null; street?: string | null; digitalAddress?: string | null }

/**
 * Reads and checks location fields on `v` (a Validator or nested Validator).
 *   required: region and town must be present (e.g. a vendor address).
 *   Otherwise they are optional; sending null for them is allowed only when `clearable` is true (application drafts).
 * Region is cleaned up to the official spelling; the digital address to the CODE-123-4567 form.
 */
export function parseLocation(v: Validator, opts: { required: boolean; clearable: boolean }): Location {
  // Region and town can be cleared only in drafts; the optional fields can always be cleared with null.
  const must = (name: string, max: number) => v.string(name, { max, nullable: opts.clearable, collapse: true, ...(name === "region" ? {} : { format: "label" as const }), ...(opts.required ? { required: true, min: 1 } : {}) });
  const may = (name: string, max: number) => v.string(name, { max, nullable: true, collapse: true, ...(name === "digitalAddress" ? {} : { format: "label" as const }) });
  const regionRaw = must("region", 100);
  const town = must("town", 100);
  const area = may("area", 100);
  const street = may("street", 200);
  const digitalRaw = may("digitalAddress", 20);

  let region: string | null | undefined = regionRaw;
  if (typeof regionRaw === "string" && regionRaw !== "") {
    const official = normalizeRegion(regionRaw);
    if (!official) v.fail("region", `Must be one of: ${GHANA_REGIONS.join(", ")}`);
    region = official;
  }
  let digitalAddress: string | null | undefined = digitalRaw;
  if (typeof digitalRaw === "string" && digitalRaw !== "") {
    const clean = normalizeDigitalAddress(digitalRaw);
    if (!clean) v.fail("digitalAddress", "Must look like GA-184-5432 (GhanaPostGPS digital address)");
    digitalAddress = clean;
  }
  return { region, town, area, street, digitalAddress };
}
