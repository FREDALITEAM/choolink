"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type {
  CreateOrderResultDto,
  OrderDto,
  OrderStatus,
  OrderSummaryDto,
  PaymentDto,
  PaymentStatusDto,
} from "@/lib/api/types/order";
import type { ReviewDto } from "@/lib/api/types/review";
import { toast } from "@/lib/toast";
import { pollingOptions } from "@/lib/hooks/polling";

export const orderKeys = {
  all: ["orders"] as const,
  list: (active: boolean, page: number) => [...orderKeys.all, "list", active, page] as const,
  detail: (id: string) => [...orderKeys.all, "detail", id] as const,
  payment: (reference: string) => ["payments", reference] as const,
};

export const FINAL_STATUSES: readonly OrderStatus[] = [
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
];
export const isActive = (status: OrderStatus) => !FINAL_STATUSES.includes(status);

/** The order the customer just paid for, so the Paystack return page can link back to it and retry. */
const LAST_ORDER_KEY = "cl_last_order";
export function rememberLastOrder(orderId: string) {
  try {
    sessionStorage.setItem(LAST_ORDER_KEY, orderId);
  } catch {
    // Without storage the return page still works; it links to the order list instead.
  }
}
export function readLastOrder(): string | null {
  try {
    return sessionStorage.getItem(LAST_ORDER_KEY);
  } catch {
    return null;
  }
}

export function useOrders(
  active: boolean,
  page: number,
  enabled = true,
  pollIntervalMs?: number,
) {
  return useQuery({
    queryKey: orderKeys.list(active, page),
    enabled,
    queryFn: ({ signal }) =>
      api.get<OrderSummaryDto[]>("orders", {
        query: { active: String(active), page, limit: 10 },
        signal,
      }),
    ...(pollIntervalMs
      ? pollingOptions<Awaited<ReturnType<typeof api.get<OrderSummaryDto[]>>>>(
          pollIntervalMs,
          (query) =>
            Boolean(query.state.data?.data.some((order) => isActive(order.status))),
        )
      : {}),
  });
}

/** One order. Polled every 15 seconds while it is still moving (TanStack pauses polling while the tab is hidden). */
export function useOrder(id: string) {
  return useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: async ({ signal }) => (await api.get<OrderDto>(`orders/${id}`, { signal })).data,
    ...pollingOptions<OrderDto>(15_000, (query) =>
      Boolean(query.state.data && isActive(query.state.data.status)),
    ),
  });
}

type SavedReviewDto = ReviewDto & { canEdit: boolean };
type SaveReviewBody = { rating: number; comment: string | null };

export function useSaveOrderReview(orderId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (body: SaveReviewBody) =>
      (await api.put<SavedReviewDto>(`orders/${orderId}/review`, { body })).data,
    onSuccess: async (review) => {
      toast.success("Thanks for your review");
      queryClient.setQueryData<OrderDto>(orderKeys.detail(orderId), (current) =>
        current
          ? {
              ...current,
              review: {
                enabled: true,
                canReview: false,
                canEdit: review.canEdit,
                review: { ...review, hidden: false },
              },
            }
          : current,
      );
      await queryClient.invalidateQueries({ queryKey: orderKeys.detail(orderId) });
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export type CreateOrderBody = {
  items: {
    mealId: string;
    quantity: number;
    extras: { extraId: string; optionId: string; quantity: number }[];
  }[];
  fulfilment: "PICKUP" | "DELIVERY";
  deliveryZoneId: string | null;
  paymentMode: "SELF" | "PAY_FOR_ME" | "COMMUNITY";
  recipientName?: string | null;
  addressId?: string | null;
  delivery?: {
    town?: string | null;
    area: string;
    landmark: string | null;
    directions?: string | null;
  } | null;
  recipientPhone?: string | null;
  note?: string | null;
  payForMe?: { displayName: string | null; message: string | null };
  community?: { displayName: string | null; story: string | null };
};

// mirrors OrderController.create(): no toast here, the checkout page explains every outcome itself.
export function useCreateOrder() {
  const mutation = useMutation({
    mutationFn: async (body: CreateOrderBody) =>
      (await api.post<CreateOrderResultDto>("orders", { body })).data,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/** Opens (or reopens) the Paystack page for an unpaid order of your own. The API reuses a page opened in the last 30 minutes. */
export function usePayOrder() {
  const mutation = useMutation({
    mutationFn: async (orderId: string) =>
      (await api.post<PaymentDto>(`orders/${orderId}/pay`)).data,
    onError: (error) => toast.error(error),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useCancelOrder(orderId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (reason: string | null) =>
      (
        await api.post<{ requested: boolean; order: OrderDto }>(`orders/${orderId}/cancel`, {
          body: reason ? { reason } : {},
        })
      ).data,
    onSuccess: ({ requested, order }) => {
      queryClient.setQueryData(orderKeys.detail(orderId), order);
      void queryClient.invalidateQueries({ queryKey: [...orderKeys.all, "list"] });
      toast.success(
        requested ? "Your request to cancel was sent to the vendor." : "Order cancelled.",
      );
    },
    onError: (error) => toast.error(error),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

/** Delivery orders: the buyer confirms the food arrived, which completes the order (no code). */
export function useConfirmReceived(orderId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => (await api.post<OrderDto>(`orders/${orderId}/received`)).data,
    onSuccess: (order) => {
      queryClient.setQueryData(orderKeys.detail(orderId), order);
      void queryClient.invalidateQueries({ queryKey: [...orderKeys.all, "list"] });
      toast.success("Thanks for confirming. Enjoy your chop!");
    },
    onError: (error) => toast.error(error),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export type DeliveryUpdate = {
  town: string | null;
  area: string;
  landmark: string | null;
  directions: string | null;
  recipientPhone: string | null;
};

export function useUpdateDelivery(orderId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (body: DeliveryUpdate) =>
      (await api.patch<OrderDto>(`orders/${orderId}/delivery`, { body })).data,
    onSuccess: (order) => {
      queryClient.setQueryData(orderKeys.detail(orderId), order);
      toast.success("Delivery details updated. The vendor has been told.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

const FAST_POLL_MS = 2_000;
export const FAST_POLL_FOR_MS = 60_000;
const SLOW_POLL_MS = 10_000;

/**
 * Payment result for the Paystack return page. The API verifies with Paystack on read, so polling is safe to repeat:
 * every 2 seconds for a minute, then every 10 seconds, and never again once the payment is settled.
 */
export function usePaymentStatus(reference: string | null, startedAt: number) {
  return useQuery({
    queryKey: orderKeys.payment(reference ?? ""),
    enabled: Boolean(reference),
    retry: 2,
    queryFn: async ({ signal }) =>
      (
        await api.get<PaymentStatusDto>(`payments/${encodeURIComponent(reference ?? "")}`, {
          signal,
          noRedirect: true,
        })
      ).data,
    refetchInterval: (query) => {
      if (query.state.data && query.state.data.status !== "PENDING") return false;
      return Date.now() - startedAt < FAST_POLL_FOR_MS ? FAST_POLL_MS : SLOW_POLL_MS;
    },
  });
}
