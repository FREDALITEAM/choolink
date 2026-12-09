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
import { pollingOptions } from "@/lib/hooks/polling";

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

const pendingReadIds = new Set<string>();
let markAllPending = false;

/**
 * The unread badge: refreshed every 15 seconds while the tab is visible, and when it regains focus. With `vendorId` it counts
 * that workspace's notifications only (the unread-count endpoint is account-wide, so this reads the filtered list's total).
 */
export function useUnreadCount(enabled: boolean, vendorId?: string) {
  return useQuery<number>({
    queryKey: vendorId ? [...notificationKeys.unread(), vendorId] : notificationKeys.unread(),
    enabled,
    ...pollingOptions<number>(15_000, () => enabled),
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
    retry: 2,
    refetchOnWindowFocus: true,
  });
}

/** Marks read at once (list and badge), puts it back if the API refuses. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (ids: string[] | "all") => {
      if (ids === "all") return api.post("notifications/read-all");
      return Promise.all(ids.map((id) => api.post(`notifications/${id}/read`)));
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: notificationKeys.all });
      // every cached list (the whole account's and a workspace's) shows the change
      const lists = queryClient.getQueriesData<Pages>({ queryKey: notificationKeys.lists() });
      const unreadQueries = queryClient.getQueriesData<number>({
        queryKey: notificationKeys.unread(),
      });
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
      for (const [key, unread] of unreadQueries) {
        if (unread === undefined) continue;
        const scope = key.at(-1);
        const matchingLists = lists.filter(([listKey]) =>
          scope === undefined || scope === "unread"
            ? listKey.at(-1) === "all"
            : listKey.at(-1) === scope,
        );
        const matchedIds = new Set(
          matchingLists.flatMap(([, list]) =>
            (list?.pages ?? [])
              .flatMap((page) => page.data)
              .filter(
                (notification) =>
                  !notification.read && (ids === "all" || ids.includes(notification.id)),
              )
              .map((notification) => notification.id),
          ),
        );
        const decrement = matchingLists.length
          ? matchedIds.size
          : ids === "all"
            ? unread
            : Math.min(unread, ids.length);
        queryClient.setQueryData<number>(key, ids === "all" ? 0 : Math.max(0, unread - decrement));
      }
      return { lists, unreadQueries, ids };
    },
    onError: (error, _ids, context) => {
      for (const [key, list] of context?.lists ?? []) queryClient.setQueryData(key, list);
      for (const [key, unread] of context?.unreadQueries ?? [])
        queryClient.setQueryData(key, unread);
      toast.error(error);
    },
    onSettled: (_data, _error, ids) => {
      if (ids === "all") markAllPending = false;
      else ids.forEach((id) => pendingReadIds.delete(id));
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
  function markRead(ids: string[] | "all") {
    if (ids === "all") {
      if (markAllPending) return;
      markAllPending = true;
      mutation.mutate(ids);
      return;
    }
    const newIds = ids.filter((id) => !pendingReadIds.has(id));
    if (!newIds.length) return;
    newIds.forEach((id) => pendingReadIds.add(id));
    mutation.mutate(newIds);
  }
  return { markRead, isPending: mutation.isPending };
}
