"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/lib/api/client";
import type { PublicVendorDto, StorefrontDto } from "@/lib/api/types/marketplace";
import type { QuoteDto } from "@/lib/api/types/order";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { toast } from "@/lib/toast";
import { useMe } from "@/features/auth/hooks";
import {
  cartCount,
  quoteRequestBody,
  useCartStore,
  type CartStore,
  type CartVendor,
  type NewCartLine,
} from "./store";

export const cartKeys = {
  quote: (body: unknown) => ["cart", "quote", body] as const,
  vendor: (slug: string) => ["cart", "vendor", slug] as const,
};

/** Loads the saved cart after the first render, so server and browser markup agree. */
export function useHydrateCart() {
  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);
}

/**
 * Which store the checkout works on: the cart, or the one-meal "buy now" order (`/checkout?buy=now`). Everything outside
 * checkout uses the cart.
 */
export const CartSourceContext = createContext<CartStore>(useCartStore);
export const useCartSource = () => useContext(CartSourceContext);

/** The cart as the UI needs it. `count` is 0 until the saved cart has loaded. */
export function useCart() {
  const cart = useCartSource()(
    useShallow((s) => ({
      hydrated: s.hydrated,
      vendorId: s.vendorId,
      vendorName: s.vendorName,
      vendorSlug: s.vendorSlug,
      lines: s.lines,
      fulfilment: s.fulfilment,
      deliveryZoneId: s.deliveryZoneId,
    })),
  );
  return { ...cart, count: cart.hydrated ? cartCount(cart.lines) : 0 };
}

export const OWN_STORE_MESSAGE = "You can't order from your own store.";

/** True when the signed-in person owns or works at this vendor: the API refuses their orders there. */
export function useIsOwnStore(vendorId: string) {
  const { data: me } = useMe();
  return me?.vendors.some((v) => v.id === vendorId) ?? false;
}

/** Adds a line. When the cart belongs to another vendor the shell's dialog asks first. */
export function useAddToCart() {
  const { data: me } = useMe();
  return (vendor: CartVendor, line: NewCartLine) => {
    if (me?.vendors.some((v) => v.id === vendor.id)) {
      toast.error(OWN_STORE_MESSAGE);
      return "own_store" as const;
    }
    const result = useCartStore.getState().requestAdd(vendor, line);
    if (result === "added") toast.success(`${line.name} added to your cart.`);
    return result;
  };
}

/** What the API thinks of this cart right now. The prices in it are the only ones the UI shows as totals. */
export function useQuote({ fresh = false }: { fresh?: boolean } = {}) {
  const me = useMe();
  const state = useCartSource()(
    useShallow((s) => ({
      hydrated: s.hydrated,
      lines: s.lines,
      fulfilment: s.fulfilment,
      deliveryZoneId: s.deliveryZoneId,
    })),
  );
  const bodyKey = JSON.stringify(quoteRequestBody(state));
  const debouncedKey = useDebouncedValue(bodyKey, 400);
  const debounced = JSON.parse(debouncedKey) as ReturnType<typeof quoteRequestBody>;
  const needsZone = state.fulfilment === "DELIVERY" && !state.deliveryZoneId;
  const enabled = Boolean(me.data) && state.hydrated && state.lines.length > 0 && !needsZone;

  const query = useQuery({
    queryKey: cartKeys.quote(debounced),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: fresh ? 0 : 30_000,
    refetchOnMount: fresh ? "always" : true,
    queryFn: async ({ signal }) =>
      (await api.post<QuoteDto>("orders/quote", { body: debounced, signal })).data,
  });

  return {
    signedIn: Boolean(me.data),
    signedInKnown: !me.isPending,
    needsZone,
    quote: enabled ? query.data : undefined,
    isChecking: enabled && (query.isPending || query.isPlaceholderData || debouncedKey !== bodyKey),
    error: enabled ? query.error : null,
    refetch: query.refetch,
  };
}

/** The vendor's delivery zones and basics for the cart, from the public storefront endpoint. */
export function useCartVendor(slug: string | null) {
  return useQuery({
    queryKey: cartKeys.vendor(slug ?? ""),
    enabled: Boolean(slug),
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<StorefrontDto>(`marketplace/vendors/${slug}`, { signal });
      return { vendor: data.vendor as PublicVendorDto, zones: data.deliveryZones };
    },
  });
}
