"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ApiResult } from "@/lib/api/types/common";
import type { UnreadCountDto } from "@/lib/api/types/config";
import { toast } from "@/lib/toast";
import { pollingOptions } from "@/lib/hooks/polling";
import { dismissOrderPushNotifications } from "@/lib/pwa/dismissOrderPush";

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

/** Apply a push to the visible notification data immediately; the following fetch reconciles it with the server. */
export function cachePushedNotification(queryClient: QueryClient, notification: NotificationDto) {
  const listKeys = [
    notificationKeys.list(),
    ...(notification.vendorId ? [notificationKeys.list(notification.vendorId)] : []),
  ];
  const existing = listKeys.some((key) =>
    queryClient
      .getQueryData<Pages>(key)
      ?.pages.some((page) => page.data.some((item) => item.id === notification.id)),
  );
  if (existing) return;

  for (const key of listKeys) {
    const current = queryClient.getQueryData<Pages>(key);
    if (!current) {
      queryClient.setQueryData<Pages>(key, {
        pages: [
          {
            data: [notification],
            meta: { page: 1, limit: PAGE, total: 1, totalPages: 1 },
            message: "",
          },
        ],
        pageParams: [1],
      });
      continue;
    }

    const firstPage = current.pages[0];
    if (!firstPage) continue;
    const total = firstPage.meta?.total;
    queryClient.setQueryData<Pages>(key, {
      ...current,
      pages: [
        {
          ...firstPage,
          data: [notification, ...firstPage.data.filter((item) => item.id !== notification.id)],
          meta:
            total === undefined
              ? firstPage.meta
              : {
                  ...firstPage.meta,
                  total: total + 1,
                  totalPages: Math.ceil((total + 1) / (firstPage.meta?.limit ?? PAGE)),
                },
        },
        ...current.pages.slice(1).map((page) => ({
          ...page,
          data: page.data.filter((item) => item.id !== notification.id),
        })),
      ],
      pageParams: current.pageParams,
    });
  }

  queryClient.setQueryData<number>(notificationKeys.unread(), (count) => (count ?? 0) + 1);
  if (notification.vendorId) {
    const vendorUnreadKey = [...notificationKeys.unread(), notification.vendorId] as const;
    queryClient.setQueryData<number>(vendorUnreadKey, (count) => (count ?? 0) + 1);
  }
}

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

/** Acknowledge the notifications represented by one order snapshot without affecting later updates or other vendors. */
export function useAcknowledgeVendorOrderNotifications(vendorId: string, orderId: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (seenThrough: number) =>
      api.post<{ notificationIds: string[] }>(
        `vendor/orders/${orderId}/notifications/read`,
        {
          body: { seenThrough: new Date(seenThrough).toISOString() },
          vendorId,
        },
      ),
    retry: 1,
    onMutate: () => dismissOrderPushNotifications(orderId),
    onSuccess: ({ data }) => {
      const ids = new Set(data.notificationIds);
      if (ids.size === 0) return;

      const lists = queryClient.getQueriesData<Pages>({ queryKey: notificationKeys.lists() });
      const knownIds = new Set<string>();
      const knownUnread = new Set<string>();
      for (const [, list] of lists) {
        for (const notification of (list?.pages ?? []).flatMap((page) => page.data)) {
          if (!ids.has(notification.id)) continue;
          knownIds.add(notification.id);
          if (!notification.read) knownUnread.add(notification.id);
        }
      }

      const readAt = new Date().toISOString();
      for (const [key, list] of lists) {
        if (!list) continue;
        queryClient.setQueryData<Pages>(key, {
          ...list,
          pages: list.pages.map((page) => ({
            ...page,
            data: page.data.map((notification) =>
              ids.has(notification.id)
                ? { ...notification, read: true, readAt: notification.readAt ?? readAt }
                : notification,
            ),
          })),
        });
      }

      const unreadToRemove = [...ids].filter(
        (id) => !knownIds.has(id) || knownUnread.has(id),
      ).length;
      if (unreadToRemove > 0) {
        const unreadQueries = queryClient.getQueriesData<number>({
          queryKey: notificationKeys.unread(),
        });
        for (const [key, unread] of unreadQueries) {
          const scopeVendorId = key[2];
          if (unread === undefined || (scopeVendorId !== undefined && scopeVendorId !== vendorId))
            continue;
          queryClient.setQueryData<number>(
            key,
            Math.max(0, unread - unreadToRemove),
          );
        }
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });

  return { acknowledge: mutation.mutateAsync, isPending: mutation.isPending };
}
