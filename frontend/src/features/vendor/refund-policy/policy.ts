"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { VendorRefundPolicyDto } from "@/lib/api/types/vendor";

export const vendorRefundPolicyKey = ["vendor-refund-policy"] as const;

export function useVendorRefundPolicy(version?: string) {
  const suffix = version ? `/${encodeURIComponent(version)}` : "";
  return useQuery({
    queryKey: [...vendorRefundPolicyKey, version ?? "current"],
    queryFn: async ({ signal }) =>
      (await api.get<VendorRefundPolicyDto>(`policies/vendor-refund${suffix}`, { signal })).data,
    staleTime: 60_000,
  });
}
