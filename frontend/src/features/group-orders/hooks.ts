"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type {
  GroupOrderCartItem,
  GroupOrderDto,
  GroupOrderListDto,
  GroupOrderPreviewDto,
  GroupOrderStartBody,
  GroupOrderMenuDto,
} from "@/lib/api/types/group-order";
import { pollingOptions } from "@/lib/hooks/polling";
import { toast } from "@/lib/toast";

export const groupOrderKeys = {
  all: ["group-orders"] as const,
  lists: () => [...groupOrderKeys.all, "list"] as const,
  list: (open: boolean | undefined, page: number) =>
    [...groupOrderKeys.lists(), open, page] as const,
  detail: (id: string) => [...groupOrderKeys.all, "detail", id] as const,
  preview: (code: string) => [...groupOrderKeys.all, "preview", code] as const,
  menu: (slug: string) => ["marketplace", "storefront", slug] as const,
};

export function useGroupOrders(open: boolean | undefined, page = 1, enabled = true) {
  return useQuery({
    queryKey: groupOrderKeys.list(open, page),
    enabled,
    queryFn: async ({ signal }) =>
      api.get<GroupOrderListDto[]>("group-orders", {
        query: { open: open === undefined ? undefined : String(open), page, limit: 10 },
        signal,
      }),
    refetchOnWindowFocus: "always",
  });
}

export function useGroupOrder(id: string) {
  return useQuery({
    queryKey: groupOrderKeys.detail(id),
    queryFn: async ({ signal }) =>
      (await api.get<GroupOrderDto>(`group-orders/${id}`, { signal })).data,
    ...pollingOptions<GroupOrderDto>(10_000, (query) =>
      Boolean(query.state.data?.status === "OPEN" && query.state.data.open),
    ),
  });
}

export function useGroupOrderPreview(code: string) {
  return useQuery({
    queryKey: groupOrderKeys.preview(code),
    queryFn: async ({ signal }) =>
      (
        await api.get<GroupOrderPreviewDto>(`group-orders/preview/${encodeURIComponent(code)}`, {
          signal,
          noRedirect: true,
        })
      ).data,
  });
}

export function useGroupOrderMenu(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: groupOrderKeys.menu(slug),
    enabled,
    queryFn: async ({ signal }) =>
      (
        await api.get<GroupOrderMenuDto>(`marketplace/vendors/${encodeURIComponent(slug)}`, {
          signal,
        })
      ).data,
  });
}

export function useStartGroupOrder() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (body: GroupOrderStartBody) =>
      (await api.post<GroupOrderDto>("group-orders", { body })).data,
    onSuccess: async (group) => {
      await queryClient.invalidateQueries({ queryKey: groupOrderKeys.lists() });
      queryClient.setQueryData(groupOrderKeys.detail(group.id), group);
      toast.success("Your group order is ready to share.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useJoinGroupOrder() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (code: string) =>
      (await api.post<GroupOrderDto>("group-orders/join", { body: { code } })).data,
    onSuccess: async (group) => {
      await queryClient.invalidateQueries({ queryKey: groupOrderKeys.lists() });
      queryClient.setQueryData(groupOrderKeys.detail(group.id), group);
      toast.success("You joined the group order.");
    },
  });
  return {
    mutateAsync: mutation.mutateAsync,
    isPending: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error,
  };
}

export function useSaveGroupItems(id: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (items: GroupOrderCartItem[]) =>
      (await api.put<GroupOrderDto>(`group-orders/${id}/items`, { body: { items } })).data,
    onSuccess: (group) => {
      queryClient.setQueryData(groupOrderKeys.detail(id), group);
      void queryClient.invalidateQueries({ queryKey: groupOrderKeys.lists() });
      toast.success("Your meals were saved.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useGroupOrderAction(id: string, action: "leave" | "cancel") {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () =>
      action === "leave"
        ? (await api.post<{ left: boolean }>(`group-orders/${id}/leave`)).data
        : (await api.post<GroupOrderDto>(`group-orders/${id}/cancel`)).data,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupOrderKeys.detail(id) }),
        queryClient.invalidateQueries({ queryKey: groupOrderKeys.lists() }),
      ]);
      toast.success(action === "leave" ? "You left the group order." : "Group order cancelled.");
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useRemoveGroupMember(id: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (userId: string) =>
      (
        await api.delete<GroupOrderDto>(`group-orders/${id}/members/${encodeURIComponent(userId)}`)
      ).data,
    onSuccess: (group) => queryClient.setQueryData(groupOrderKeys.detail(id), group),
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}
