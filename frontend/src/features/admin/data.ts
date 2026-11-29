"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { AdminRefundSummaryDto } from "@/lib/api/types/admin";
import { toast } from "@/lib/toast";

type Query = Record<string, string | number | boolean | null | undefined>;

export const adminKeys = {
  all: ["admin"] as const,
  list: (path: string, query: Query) => ["admin", "list", path, query] as const,
  get: (path: string, query?: Query) => ["admin", "get", path, query ?? {}] as const,
};

export function useAdminRefundSummary(enabled = true) {
  return useQuery({
    queryKey: adminKeys.get("admin/refunds/summary"),
    queryFn: async ({ signal }) =>
      (await api.get<AdminRefundSummaryDto>("admin/refunds/summary", { signal })).data,
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

/** A paginated admin list. Keeps the previous page on screen while the next one loads. */
export function useAdminList<T>(path: string, query: Query, enabled = true) {
  return useQuery({
    queryKey: adminKeys.list(path, query),
    queryFn: ({ signal }) => api.get<T[]>(path, { query: { limit: 20, ...query }, signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** One admin resource (or a list endpoint that is not paginated). */
export function useAdminGet<T>(path: string, query?: Query, enabled = true) {
  return useQuery({
    queryKey: adminKeys.get(path, query),
    queryFn: async ({ signal }) => (await api.get<T>(path, { query, signal })).data,
    enabled,
  });
}

/** The total of a filtered list (for the overview's work queues), or null without permission. */
export function useAdminCount(path: string, query: Query, enabled: boolean) {
  const result = useQuery({
    queryKey: adminKeys.list(path, { ...query, limit: 1 }),
    queryFn: ({ signal }) => api.get<unknown[]>(path, { query: { ...query, limit: 1 }, signal }),
    enabled,
  });
  return {
    count: result.data?.meta?.total ?? null,
    isPending: enabled && result.isPending,
    isError: result.isError,
  };
}

type Write = { method: "post" | "put" | "patch" | "delete"; path: string; body?: unknown };

/**
 * Every admin write: shows the API's own success message (or `fallback`), then refreshes everything in the console,
 * because one decision changes several lists (a cancel creates a refund, an approval changes the queues).
 * Errors are thrown to the caller, which shows them next to the action.
 */
export function useAdminWrite() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async ({ method, path, body }: Write & { fallback?: string }) =>
      api[method]<unknown>(path, body === undefined ? {} : { body }),
    onSuccess: (result, { fallback }) => {
      const message = result.message?.trim();
      toast.success(
        message && message !== "Operation done successfully" ? message : (fallback ?? "Saved."),
      );
      return queryClient.invalidateQueries({ queryKey: adminKeys.all });
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}
