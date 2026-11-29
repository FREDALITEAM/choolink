import type { MealSort } from "@/lib/api/types/marketplace";
import { toMoneyString } from "@/lib/format/money";

export type MealFilters = {
  q: string;
  categoryId: string;
  town: string;
  minPriceGhs: string;
  maxPriceGhs: string;
  pickup: boolean;
  delivery: boolean;
  availableOnly: boolean;
  sort: MealSort;
};

export const DEFAULT_SORT: MealSort = "recommended";

export const EMPTY_FILTERS: MealFilters = {
  q: "",
  categoryId: "",
  town: "",
  minPriceGhs: "",
  maxPriceGhs: "",
  pickup: false,
  delivery: false,
  availableOnly: false,
  sort: DEFAULT_SORT,
};

const SORTS: readonly MealSort[] = ["recommended", "popular", "newest", "price_asc", "price_desc"];

/** Reads the filters from the URL. Anything unknown or malformed is ignored, so a hand-edited URL never breaks the page. */
export function parseFilters(params: URLSearchParams): MealFilters {
  const text = (key: string, max = 80) => (params.get(key) ?? "").trim().slice(0, max);
  const money = (key: string) => {
    const value = text(key, 12);
    return value && toMoneyString(value) ? value : "";
  };
  const flag = (key: string) => params.get(key) === "true";
  const sort = params.get("sort") as MealSort | null;
  return {
    q: text("q"),
    categoryId: text("categoryId", 40),
    town: text("town"),
    minPriceGhs: money("minPriceGhs"),
    maxPriceGhs: money("maxPriceGhs"),
    pickup: flag("pickup"),
    delivery: flag("delivery"),
    availableOnly: flag("availableOnly"),
    sort: sort && SORTS.includes(sort) ? sort : DEFAULT_SORT,
  };
}

/** The URL (and API) query for a set of filters. Defaults are left out so URLs stay short and shareable. */
export function filtersToParams(filters: MealFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.town) params.set("town", filters.town);
  if (filters.minPriceGhs) params.set("minPriceGhs", filters.minPriceGhs);
  if (filters.maxPriceGhs) params.set("maxPriceGhs", filters.maxPriceGhs);
  if (filters.pickup) params.set("pickup", "true");
  if (filters.delivery) params.set("delivery", "true");
  if (filters.availableOnly) params.set("availableOnly", "true");
  if (filters.sort !== DEFAULT_SORT) params.set("sort", filters.sort);
  return params;
}

/** Filters that count as "active" for the chips and the clear button (the search text and sort are shown separately). */
export function activeFilterKeys(
  filters: MealFilters,
  ignore: readonly (keyof MealFilters)[] = [],
): (keyof MealFilters)[] {
  const keys: (keyof MealFilters)[] = [
    "categoryId",
    "town",
    "minPriceGhs",
    "maxPriceGhs",
    "pickup",
    "delivery",
    "availableOnly",
  ];
  return keys.filter((key) => !ignore.includes(key) && Boolean(filters[key]));
}
