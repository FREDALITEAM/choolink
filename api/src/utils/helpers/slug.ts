import { randomInt } from "crypto";

/** "Auntie Ama's Waakye Joint!" -> "auntie-amas-waakye-joint" (max 60 characters, letters and digits only). */
export function slugify(text: string): string {
  const s = text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");
  return s || "vendor";
}

/** Adds a short random suffix when the plain slug is taken: "auntie-amas-waakye-4821". */
export const slugWithSuffix = (base: string) => `${base.slice(0, 54)}-${randomInt(1000, 10000)}`;
