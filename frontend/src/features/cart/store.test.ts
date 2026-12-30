// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_LINE_QUANTITY,
  cartCount,
  lineIdFor,
  quoteRequestBody,
  useCartStore,
  type CartVendor,
  type NewCartLine,
} from "./store";

const kitchen: CartVendor = {
  id: "v1",
  name: "Kitchen",
  slug: "kitchen",
  pickupEnabled: true,
  deliveryEnabled: true,
};
const grill: CartVendor = {
  id: "v2",
  name: "Grill",
  slug: "grill",
  pickupEnabled: false,
  deliveryEnabled: true,
};

const jollof = (quantity = 1, extras: NewCartLine["extras"] = []): NewCartLine => ({
  mealId: "m1",
  name: "Jollof",
  imageUrl: null,
  unitPriceGhs: "45.00",
  quantity,
  extras,
});
const egg = {
  extraId: "e1",
  optionId: "o1",
  name: "Egg",
  displayName: "Egg (Boiled)",
  priceGhs: "3.00",
  quantity: 1,
};

beforeEach(() => useCartStore.getState().clear());

describe("cart store", () => {
  it("starts a cart with the vendor's usual fulfilment", () => {
    expect(useCartStore.getState().requestAdd(kitchen, jollof())).toBe("added");
    const s = useCartStore.getState();
    expect(s.vendorId).toBe("v1");
    expect(s.fulfilment).toBe("PICKUP");
    expect(s.lines).toHaveLength(1);

    useCartStore.getState().clear();
    useCartStore.getState().requestAdd(grill, jollof());
    expect(useCartStore.getState().fulfilment).toBe("DELIVERY");
  });

  it("merges identical lines and keeps different extras apart", () => {
    const add = useCartStore.getState().requestAdd;
    add(kitchen, jollof(1));
    add(kitchen, jollof(2));
    add(kitchen, jollof(1, [egg]));
    const { lines } = useCartStore.getState();
    expect(lines).toHaveLength(2);
    expect(lines[0].quantity).toBe(3);
    expect(cartCount(lines)).toBe(4);
  });

  it("gives the same line id whatever order the extras were picked in", () => {
    const a = { ...egg, extraId: "a" };
    const b = { ...egg, extraId: "b" };
    expect(lineIdFor("m", [a, b])).toBe(lineIdFor("m", [b, a]));
  });

  it("caps a line at the backend's limit", () => {
    useCartStore.getState().requestAdd(kitchen, jollof(MAX_LINE_QUANTITY));
    useCartStore.getState().requestAdd(kitchen, jollof(5));
    expect(useCartStore.getState().lines[0].quantity).toBe(MAX_LINE_QUANTITY);
  });

  it("asks before mixing vendors, and replaces the cart only when confirmed", () => {
    const store = useCartStore.getState();
    store.requestAdd(kitchen, jollof());
    expect(
      useCartStore.getState().requestAdd(grill, { ...jollof(), mealId: "m9", name: "Wings" }),
    ).toBe("needs-confirmation");
    expect(useCartStore.getState().vendorId).toBe("v1");
    expect(useCartStore.getState().pending?.vendor.name).toBe("Grill");

    useCartStore.getState().dismissPending();
    expect(useCartStore.getState().pending).toBeNull();
    expect(useCartStore.getState().lines[0].name).toBe("Jollof");

    useCartStore.getState().requestAdd(grill, { ...jollof(), mealId: "m9", name: "Wings" });
    useCartStore.getState().confirmPending();
    const s = useCartStore.getState();
    expect(s.vendorId).toBe("v2");
    expect(s.lines.map((l) => l.name)).toEqual(["Wings"]);
    expect(s.pending).toBeNull();
  });

  it("changes quantity, removes at zero and forgets the zone for pickup", () => {
    useCartStore.getState().requestAdd(kitchen, jollof());
    const lineId = useCartStore.getState().lines[0].lineId;
    useCartStore.getState().setQuantity(lineId, 4);
    expect(useCartStore.getState().lines[0].quantity).toBe(4);

    useCartStore.getState().setFulfilment("DELIVERY");
    useCartStore.getState().setDeliveryZone("z1");
    useCartStore.getState().setFulfilment("PICKUP");
    expect(useCartStore.getState().deliveryZoneId).toBeNull();

    useCartStore.getState().setQuantity(lineId, 0);
    expect(useCartStore.getState().lines).toHaveLength(0);
  });

  it("builds the quote request without any prices", () => {
    useCartStore.getState().requestAdd(kitchen, jollof(2, [egg]));
    useCartStore.getState().setFulfilment("DELIVERY");
    useCartStore.getState().setDeliveryZone("z1");
    expect(quoteRequestBody(useCartStore.getState())).toEqual({
      items: [
        {
          mealId: "m1",
          quantity: 2,
          extras: [{ extraId: "e1", optionId: "o1", quantity: 1 }],
        },
      ],
      fulfilment: "DELIVERY",
      deliveryZoneId: "z1",
    });
  });

  it("keeps different options of one extra distinct", () => {
    const body = quoteRequestBody({
      lines: [
        {
          ...jollof(),
          lineId: "line-1",
          extras: [
            egg,
            {
              ...egg,
              optionId: "o2",
              displayName: "Egg (Fried)",
              priceGhs: "5.00",
            },
          ],
        },
      ],
      fulfilment: "PICKUP",
      deliveryZoneId: null,
    });

    expect(body.items[0].extras).toEqual([
      { extraId: "e1", optionId: "o1", quantity: 1 },
      { extraId: "e1", optionId: "o2", quantity: 1 },
    ]);
  });

  it("combines a repeated extra and option pair and resolves legacy single-option cart data", () => {
    const body = quoteRequestBody(
      {
        lines: [
          {
            ...jollof(),
            lineId: "line-1",
            extras: [
              egg,
              { ...egg, quantity: 2 },
              {
                extraId: "e2",
                name: "Drink",
                priceGhs: "4.00",
                quantity: 1,
              },
            ],
          },
        ],
        fulfilment: "PICKUP",
        deliveryZoneId: null,
      },
      new Map([["e2", "o3"]]),
    );

    expect(body.items[0].extras).toEqual([
      { extraId: "e1", optionId: "o1", quantity: 3 },
      { extraId: "e2", optionId: "o3", quantity: 1 },
    ]);
  });
});
