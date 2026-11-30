"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import {
  currentSubscription,
  pushPermission,
  pushSupported,
  type PushConfigDto,
  type PushDeviceDto,
} from "@/lib/pwa/push";

export const pushKeys = {
  config: ["push", "config"] as const,
  devices: ["push", "devices"] as const,
  local: ["push", "local"] as const,
};

export function usePushConfig(enabled = true) {
  return useQuery({
    queryKey: pushKeys.config,
    queryFn: async ({ signal }) => (await api.get<PushConfigDto>("push/config", { signal })).data,
    staleTime: 10 * 60_000,
    enabled: enabled && pushSupported(),
  });
}

/** This browser's side: permission and whether it holds a subscription. */
export function useLocalPush() {
  return useQuery({
    queryKey: pushKeys.local,
    queryFn: async () => ({
      supported: pushSupported(),
      permission: pushPermission(),
      subscribed: Boolean(await currentSubscription()),
    }),
    staleTime: 0,
  });
}

export function usePushDevices() {
  return useQuery({
    queryKey: pushKeys.devices,
    queryFn: async ({ signal }) =>
      (await api.get<PushDeviceDto[]>("push/subscriptions", { signal })).data,
  });
}

export function useRefreshPush() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: pushKeys.local });
    void queryClient.invalidateQueries({ queryKey: pushKeys.devices });
  }, [queryClient]);
}
