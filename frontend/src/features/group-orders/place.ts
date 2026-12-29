"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { CreateOrderBody } from "@/features/orders/hooks";
import type { CreateOrderResultDto } from "@/lib/api/types/order";
import type { GroupOrderDto } from "@/lib/api/types/group-order";
import { groupOrderKeys } from "./hooks";

type PlaceGroupOrderBody = Omit<CreateOrderBody, "items" | "fulfilment" | "deliveryZoneId">;
type PlaceGroupOrderResult = CreateOrderResultDto & { group: GroupOrderDto };

export function usePlaceGroupOrder(id: string) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (body: PlaceGroupOrderBody) =>
      (await api.post<PlaceGroupOrderResult>(`group-orders/${id}/place`, { body })).data,
    onSuccess: async (result) => {
      queryClient.setQueryData(groupOrderKeys.detail(id), result.group);
      await queryClient.invalidateQueries({ queryKey: groupOrderKeys.lists() });
    },
  });
  return { mutateAsync: mutation.mutateAsync, isPending: mutation.isPending };
}
