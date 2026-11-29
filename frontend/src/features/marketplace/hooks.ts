"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { CategoryDto } from "@/lib/api/types/marketplace";

export const marketKeys = {
  all: ["marketplace"] as const,
  categories: () => [...marketKeys.all, "categories"] as const,
  meals: (params: string) => [...marketKeys.all, "meals", params] as const,
  count: (params: string) => [...marketKeys.all, "count", params] as const,
  vendors: (params: string) => [...marketKeys.all, "vendors", params] as const,
};

export function useCategories() {
  return useQuery({
    queryKey: marketKeys.categories(),
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) =>
      (await api.get<CategoryDto[]>("marketplace/categories", { signal })).data,
  });
}
