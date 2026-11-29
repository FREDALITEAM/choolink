import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, activeFilterKeys, filtersToParams, parseFilters } from "./filters";

describe("filters and the URL", () => {
  it("round-trips every filter", () => {
    const filters = {
      ...EMPTY_FILTERS,
      q: "jollof",
      categoryId: "c1",
      town: "Accra",
      minPriceGhs: "10",
      maxPriceGhs: "50.50",
      pickup: true,
      delivery: true,
      availableOnly: true,
      sort: "price_asc" as const,
    };
    expect(parseFilters(filtersToParams(filters))).toEqual(filters);
  });

  it("leaves defaults out of the URL", () => {
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe("");
  });

  it("ignores malformed values", () => {
    const parsed = parseFilters(
      new URLSearchParams("sort=hax&minPriceGhs=abc&maxPriceGhs=12.345&pickup=yes"),
    );
    expect(parsed).toEqual(EMPTY_FILTERS);
  });

  it("lists the active filters", () => {
    const filters = { ...EMPTY_FILTERS, q: "x", town: "Accra", delivery: true };
    expect(activeFilterKeys(filters)).toEqual(["town", "delivery"]);
    expect(activeFilterKeys(filters, ["town"])).toEqual(["delivery"]);
  });
});
