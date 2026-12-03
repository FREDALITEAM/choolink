"use client";

import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ApiMeta } from "@/lib/api/types/common";
import { pollingOptions } from "@/lib/hooks/polling";
import type {
  CommunityRequestDto,
  ReportReason,
  ReportResultDto,
  ThankYouDto,
  ThankYouResultDto,
} from "@/lib/api/types/community";
import type { OrderDto, OrderSummaryDto, PaymentDto } from "@/lib/api/types/order";

export const communityKeys = {
  feed: () => ["community", "feed"] as const,
  detail: (id: string) => ["community", "detail", id] as const,
  thankYous: () => ["community", "thank-yous"] as const,
};

const PAGE_SIZE = 12;
/** How often an open feed re-asks while the tab is visible (it also refreshes on every visit, return and reconnect). */
const FEED_REFRESH_MS = 60_000;

/**
 * The public feed. The server-rendered first page shows at once; the feed then asks the API straight away (the server
 * copy can be up to a few seconds old, and the browser may have kept an older page), so a request posted a moment ago
 * appears on the next visit. "Load more" adds the following pages.
 */
export function useCommunityFeed(first: CommunityRequestDto[], firstMeta: ApiMeta) {
  return useInfiniteQuery({
    queryKey: communityKeys.feed(),
    initialPageParam: 1,
    initialData: { pages: [{ data: first, meta: firstMeta, message: "" }], pageParams: [1] },
    refetchOnMount: "always",
    ...pollingOptions(FEED_REFRESH_MS),
    queryFn: ({ pageParam, signal }) =>
      api.get<CommunityRequestDto[]>("community", {
        query: { page: pageParam, limit: PAGE_SIZE },
        signal,
      }),
    getNextPageParam: (last) => {
      const { page = 1, totalPages = 1 } = last.meta ?? {};
      return page < totalPages ? page + 1 : undefined;
    },
  });
}

export function useCommunityRequest(id: string, initial: CommunityRequestDto | null) {
  return useQuery({
    queryKey: communityKeys.detail(id),
    initialData: initial ?? undefined,
    refetchInterval: (query) => (query.state.data?.status === "OPEN" ? 20_000 : false),
    retry: false,
    queryFn: async ({ signal }) =>
      (await api.get<CommunityRequestDto>(`community/${id}`, { signal, noRedirect: true })).data,
  });
}

/** Finds the signed-in requester's open community order without exposing ownership in public feed data. */
export function useOwnedCommunityOrder(requestId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["community", "owned-order", requestId],
    enabled,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<OrderDto | null> => {
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const result = await api.get<OrderSummaryDto[]>("orders", {
          query: { active: "true", page, limit: 10 },
          signal,
        });
        totalPages = result.meta?.totalPages ?? page;
        const candidates = result.data.filter(
          (order) =>
            order.paymentMode === "COMMUNITY" &&
            order.paymentStatus === "UNPAID" &&
            order.status === "AWAITING_PAYMENT",
        );
        const details = await Promise.all(
          candidates.map(async ({ id }) =>
            (await api.get<OrderDto>(`orders/${id}`, { signal })).data,
          ),
        );
        const owned = details.find((order) => order.community?.id === requestId);
        if (owned) return owned;
      }
      return null;
    },
  });
}

// mirrors CommunityController.contribute()
export type ContributeInput = {
  name: string | null;
  anonymous: boolean;
  email: string | null;
  phone: string | null;
  contactConsent: boolean;
  message: string | null;
};

export function useContribute(id: string) {
  const mutation = useMutation({
    mutationFn: async (body: ContributeInput) =>
      (await api.post<PaymentDto>(`community/${id}/contribute`, { body, noRedirect: true })).data,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useReport(id: string) {
  const mutation = useMutation({
    mutationFn: async (body: { reason: ReportReason; details: string | null }) =>
      (await api.post<ReportResultDto>(`community/${id}/report`, { body })).data,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useThankYous() {
  return useQuery({
    queryKey: communityKeys.thankYous(),
    queryFn: async ({ signal }) =>
      (await api.get<ThankYouDto[]>("community/thank-you", { signal })).data,
  });
}

export function useSendThankYou(orderId: string) {
  const mutation = useMutation({
    mutationFn: async (message: string) =>
      (await api.post<ThankYouResultDto>(`orders/${orderId}/thank-you`, { body: { message } }))
        .data,
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}
