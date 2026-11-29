"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ApiResult } from "@/lib/api/types/common";
import type { UnreadCountDto } from "@/lib/api/types/config";
import { toast } from "@/lib/toast";

// mirrors dto() in notification.service.ts
export type NotificationDto = {
  id: string;
  vendorId: string | null;
  type: string;
  title: string;
  body: string;
  url: string | null;
  data: Record<string, unknown> | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
};

export const notificationKeys = {
  all: ["notifications"] as const,
  unread: () => [...notificationKeys.all, "unread"] as const,
  lists: () => [...notificationKeys.all, "list"] as const,
  /** `vendorId` narrows the list to one vendor workspace's notifications (the portal's list). */
  list: (vendorId?: string) => [...notificationKeys.lists(), vendorId ?? "all"] as const,
};

/**
 * The unread badge: refreshed every minute while the tab is visible, and when it regains focus. With `vendorId` it counts
 * that workspace's notifications only (the unread-count endpoint is account-wide, so this reads the filtered list's total).
 */
export function useUnreadCount(enabled: boolean, vendorId?: string) {
  return useQuery({
    queryKey: vendorId ? [...notificationKeys.unread(), vendorId] : notificationKeys.unread(),
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) =>
      vendorId
        ? ((
            await api.get<NotificationDto[]>("notifications", {
              query: { unreadOnly: true, vendorId, limit: 1 },
              signal,
            })
          ).meta?.total ?? 0)
        : (await api.get<UnreadCountDto>("notifications/unread-count", { signal })).data.unread,
  });
}

const PAGE = 20;
type Pages = InfiniteData<ApiResult<NotificationDto[]>, number>;

export function useNotifications(enabled = true, vendorId?: string) {
  return useInfiniteQuery({
    queryKey: notificationKeys.list(vendorId),
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<NotificationDto[]>("notifications", {
        query: { page: pageParam, limit: PAGE, ...(vendorId ? { vendorId } : {}) },
        signal,
      }),
    getNextPageParam: (last) => {
      const page = last.meta?.page ?? 1;
      return last.meta?.totalPages && page < last.meta.totalPages ? page + 1 : undefined;
    },
    refetchOnWindowFocus: true,
  });
}

/** Marks read at once (list and badge), puts it back if the API refuses. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (ids: string[] | "all") =>
      ids === "all"
        ? api.post("notifications/read-all")
        : Promise.all(ids.map((id) => api.post(`notifications/${id}/read`))),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: notificationKeys.all });
      // every cached list (the whole account's and a workspace's) shows the change
      const lists = queryClient.getQueriesData<Pages>({ queryKey: notificationKeys.lists() });
      const unread = queryClient.getQueryData<number>(notificationKeys.unread());
      const now = new Date().toISOString();
      const marked = new Set<string>();
      for (const [key, list] of lists) {
        if (!list) continue;
        queryClient.setQueryData<Pages>(key, {
          ...list,
          pages: list.pages.map((page) => ({
            ...page,
            data: page.data.map((n) => {
              if (n.read || (ids !== "all" && !ids.includes(n.id))) return n;
              marked.add(n.id);
              return { ...n, read: true, readAt: now };
            }),
          })),
        });
      }
      if (unread !== undefined) {
        queryClient.setQueryData<number>(
          notificationKeys.unread(),
          ids === "all" ? 0 : Math.max(0, unread - (lists.length ? marked.size : ids.length)),
        );
      }
      return { lists, unread };
    },
    onError: (error, _ids, context) => {
      for (const [key, list] of context?.lists ?? []) queryClient.setQueryData(key, list);
      if (context?.unread !== undefined)
        queryClient.setQueryData(notificationKeys.unread(), context.unread);
      toast.error(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
  return { markRead: mutation.mutate, isPending: mutation.isPending };
}
