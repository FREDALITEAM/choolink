import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Fulfilment } from "@/lib/api/types/order";
import { USER_DATA_CLEARED_EVENT } from "@/lib/auth/user-data";

export type CartExtra = {
  extraId: string;
  optionId?: string;
  name: string;
  displayName?: string;
  priceGhs: string;
  quantity: number;
};

export type CartLine = {
  /** Identical meal plus identical extras share one line, so the id is derived from them. */
  lineId: string;
  mealId: string;
  name: string;
  imageUrl: string | null;
  /** The listed price, shown beside the line. Totals always come from the server's quote. */
  unitPriceGhs: string;
  quantity: number;
  extras: CartExtra[];
};

export type CartVendor = {
  id: string;
  name: string;
  slug: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
};

export type NewCartLine = Omit<CartLine, "lineId">;

export const MAX_LINE_QUANTITY = 50;

type Pending = { vendor: CartVendor; line: NewCartLine };

type CartState = {
  vendorId: string | null;
  vendorName: string | null;
  vendorSlug: string | null;
  lines: CartLine[];
  fulfilment: Fulfilment | null;
  deliveryZoneId: string | null;
  // Not persisted
  hydrated: boolean;
  pending: Pending | null;
  drawerOpen: boolean;

  /** Adds a line, or stores it as `pending` when the cart belongs to another vendor (the UI then asks). */
  requestAdd: (vendor: CartVendor, line: NewCartLine) => "added" | "needs-confirmation";
  /** Replaces everything with this one line (the "buy now" store). */
  startWith: (vendor: CartVendor, line: NewCartLine) => void;
  /** Replaces the saved cart with the server-reviewed contents of an order-again cart. */
  replaceWith: (
    vendor: CartVendor,
    lines: NewCartLine[],
    fulfilment: Fulfilment,
    deliveryZoneId: string | null,
  ) => void;
  confirmPending: () => void;
  dismissPending: () => void;
  setQuantity: (lineId: string, quantity: number) => void;
  removeLine: (lineId: string) => void;
  clear: () => void;
  setFulfilment: (fulfilment: Fulfilment) => void;
  setDeliveryZone: (zoneId: string | null) => void;
  setDrawerOpen: (open: boolean) => void;
};

export function lineIdFor(mealId: string, extras: readonly CartExtra[]): string {
  const key = [...extras]
    .sort(
      (a, b) =>
        a.extraId.localeCompare(b.extraId) ||
        (a.optionId ?? "").localeCompare(b.optionId ?? ""),
    )
    .map((e) => `${e.extraId}:${e.optionId ?? ""}x${e.quantity}`)
    .join(",");
  return `${mealId}|${key}`;
}

const emptyCart = {
  vendorId: null,
  vendorName: null,
  vendorSlug: null,
  lines: [] as CartLine[],
  fulfilment: null,
  deliveryZoneId: null,
};

function defaultFulfilment(vendor: CartVendor): Fulfilment {
  return vendor.pickupEnabled || !vendor.deliveryEnabled ? "PICKUP" : "DELIVERY";
}

function withLine(lines: CartLine[], line: NewCartLine): CartLine[] {
  const lineId = lineIdFor(line.mealId, line.extras);
  const existing = lines.find((l) => l.lineId === lineId);
  if (existing) {
    return lines.map((l) =>
      l.lineId === lineId
        ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + line.quantity) }
        : l,
    );
  }
  return [...lines, { ...line, lineId, quantity: Math.min(MAX_LINE_QUANTITY, line.quantity) }];
}

function startCart(vendor: CartVendor, line: NewCartLine) {
  return {
    vendorId: vendor.id,
    vendorName: vendor.name,
    vendorSlug: vendor.slug,
    lines: withLine([], line),
    fulfilment: defaultFulfilment(vendor),
    deliveryZoneId: null,
  };
}

/**
 * Two stores share this shape: the cart (`useCartStore`, kept in localStorage) and the one-meal "buy now" order
 * (`useBuyNowStore`, kept in sessionStorage so it survives a sign-in redirect in the same tab). Buying a meal straight
 * away never touches the cart.
 */
function createCartStore(name: string, storage: () => Storage) {
  const store = create<CartState>()(
    persist(
      (set, get) => ({
        ...emptyCart,
        hydrated: false,
        pending: null,
        drawerOpen: false,

        requestAdd: (vendor, line) => {
          const { vendorId, lines } = get();
          if (vendorId === null || lines.length === 0) {
            set(startCart(vendor, line));
            return "added";
          }
          if (vendorId !== vendor.id) {
            set({ pending: { vendor, line } });
            return "needs-confirmation";
          }
          set({ lines: withLine(lines, line) });
          return "added";
        },

        confirmPending: () => {
          const { pending } = get();
          if (!pending) return;
          set({ ...startCart(pending.vendor, pending.line), pending: null });
        },

        dismissPending: () => set({ pending: null }),

        startWith: (vendor, line) => set({ ...startCart(vendor, line), pending: null }),

        replaceWith: (vendor, lines, fulfilment, deliveryZoneId) =>
          set({
            vendorId: vendor.id,
            vendorName: vendor.name,
            vendorSlug: vendor.slug,
            lines: lines.map((line) => ({ ...line, lineId: lineIdFor(line.mealId, line.extras) })),
            fulfilment,
            deliveryZoneId: fulfilment === "DELIVERY" ? deliveryZoneId : null,
            pending: null,
            drawerOpen: false,
          }),

        setQuantity: (lineId, quantity) =>
          set((state) => ({
            lines:
              quantity <= 0
                ? state.lines.filter((l) => l.lineId !== lineId)
                : state.lines.map((l) =>
                    l.lineId === lineId
                      ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, quantity) }
                      : l,
                  ),
          })),

        removeLine: (lineId) =>
          set((state) => ({ lines: state.lines.filter((l) => l.lineId !== lineId) })),

        clear: () => set({ ...emptyCart }),

        setFulfilment: (fulfilment) =>
          set({
            fulfilment,
            deliveryZoneId: fulfilment === "PICKUP" ? null : get().deliveryZoneId,
          }),

        setDeliveryZone: (deliveryZoneId) => set({ deliveryZoneId }),

        setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
      }),
      {
        name,
        version: 1,
        storage: createJSONStorage(storage),
        // The server and the first client render must agree, so the saved cart is loaded after mount.
        skipHydration: true,
        partialize: (state) => ({
          vendorId: state.vendorId,
          vendorName: state.vendorName,
          vendorSlug: state.vendorSlug,
          lines: state.lines,
          fulfilment: state.fulfilment,
          deliveryZoneId: state.deliveryZoneId,
        }),
        onRehydrateStorage: () => () => store.setState({ hydrated: true }),
      },
    ),
  );
  return store;
}

export type CartStore = ReturnType<typeof createCartStore>;

export const useCartStore = createCartStore("cl_cart_v1", () => localStorage);
export const useBuyNowStore = createCartStore("cl_buy_now_v1", () => sessionStorage);

// A cart belongs to the person who built it: empty both on sign-out or when the session ends (see clearUserData()).
if (typeof window !== "undefined") {
  window.addEventListener(USER_DATA_CLEARED_EVENT, () => {
    useCartStore.getState().clear();
    useBuyNowStore.getState().clear();
  });
}

/** Number of plates in the cart (sum of line quantities). */
export const cartCount = (lines: readonly CartLine[]) =>
  lines.reduce((sum, l) => sum + l.quantity, 0);

/** The body of `POST /orders/quote`. */
export function quoteRequestBody(
  state: Pick<CartState, "lines" | "fulfilment" | "deliveryZoneId">,
  optionIds: ReadonlyMap<string, string> = new Map(),
) {
  return {
    items: state.lines.map((l) => ({
      mealId: l.mealId,
      quantity: l.quantity,
      extras: [
        ...l.extras.reduce(
          (entries, extra) => {
            const optionId = extra.optionId || optionIds.get(extra.extraId) || "";
            const key = `${extra.extraId}:${optionId}`;
            const current = entries.get(key);
            entries.set(key, {
              extraId: extra.extraId,
              optionId,
              quantity: (current?.quantity ?? 0) + extra.quantity,
            });
            return entries;
          },
          new Map<string, { extraId: string; optionId: string; quantity: number }>(),
        ).values(),
      ],
    })),
    fulfilment: state.fulfilment ?? "PICKUP",
    deliveryZoneId: state.fulfilment === "DELIVERY" ? state.deliveryZoneId : null,
  };
}
