import type { Route } from "next";

// Pages for these routes arrive in later phases; until then typedRoutes does not know them, so the casts live here.
export const mealHref = (id: string) => `/meals/${encodeURIComponent(id)}` as Route;
export const vendorHref = (slug: string) => `/vendors/${encodeURIComponent(slug)}` as Route;
