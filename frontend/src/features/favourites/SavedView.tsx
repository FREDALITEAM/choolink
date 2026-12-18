"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";
import type {
  FavouriteMealsDto,
  FavouriteVendorsDto,
} from "@/lib/api/types/engagement";
import { useSetting } from "@/lib/config/ConfigProvider";
import type { ApiMeta } from "@/lib/api/types/common";
import { VendorCard } from "@/components/shared/VendorCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { MealGrid } from "@/components/customer/MealCards";
import { useQuery } from "@tanstack/react-query";
import { favouriteKeys } from "./hooks";
import { useMe } from "@/features/auth/hooks";

const LIMIT = 12;

export function SavedView() {
  const router = useRouter();
  const enabled = useSetting("favourites.enabled", false);
  const me = useMe();
  const [tab, setTab] = useState("meals");
  const [mealPage, setMealPage] = useState(1);
  const [vendorPage, setVendorPage] = useState(1);
  const meals = useQuery({
    queryKey: favouriteKeys.meals(me.data?.id ?? "", mealPage),
    enabled: enabled && Boolean(me.data) && tab === "meals",
    queryFn: async ({ signal }) =>
      api.get<FavouriteMealsDto>("favourites/meals", {
        query: { page: mealPage, limit: LIMIT },
        signal,
      }),
  });
  const vendors = useQuery({
    queryKey: favouriteKeys.vendors(me.data?.id ?? "", vendorPage),
    enabled: enabled && Boolean(me.data) && tab === "vendors",
    queryFn: async ({ signal }) =>
      api.get<FavouriteVendorsDto>("favourites/vendors", {
        query: { page: vendorPage, limit: LIMIT },
        signal,
      }),
  });
  const backendDisabled =
    meals.data?.meta?.enabled === false || vendors.data?.meta?.enabled === false;

  useEffect(() => {
    if (!enabled || backendDisabled) router.replace("/");
    else if (!me.isPending && !me.data) {
      router.replace(`/login?next=${encodeURIComponent("/saved")}`);
    }
  }, [backendDisabled, enabled, me.data, me.isPending, router]);

  if (!enabled || backendDisabled || !me.data) return null;

  const mealMeta: ApiMeta = meals.data?.meta ?? {};
  const vendorMeta: ApiMeta = vendors.data?.meta ?? {};

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-gold-700 uppercase">
          Your collection
        </p>
        <h1 className="text-[28px] leading-8 font-extrabold tracking-[-0.02em] text-navy">
          Saved
        </h1>
      </header>
      <section className="rounded-2xl border border-line bg-white p-3 shadow-card sm:p-5">
        <Tabs
          label="Saved items"
          value={tab}
          onValueChange={(value) => setTab(value)}
          items={[
            {
              value: "meals",
              label: "Meals",
              content: (
                <SavedContent
                  isPending={meals.isPending}
                  error={meals.error}
                  retry={() => void meals.refetch()}
                  data={meals.data?.data ?? []}
                  meta={mealMeta}
                  page={mealPage}
                  onPage={setMealPage}
                >
                  {(items) => <MealGrid meals={items} />}
                </SavedContent>
              ),
            },
            {
              value: "vendors",
              label: "Stores",
              content: (
                <SavedContent
                  isPending={vendors.isPending}
                  error={vendors.error}
                  retry={() => void vendors.refetch()}
                  data={vendors.data?.data ?? []}
                  meta={vendorMeta}
                  page={vendorPage}
                  onPage={setVendorPage}
                >
                  {(items) => (
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((vendor) => (
                        <li key={vendor.id}>
                          <VendorCard vendor={vendor} />
                        </li>
                      ))}
                    </ul>
                  )}
                </SavedContent>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}

function SavedContent<T>({
  isPending,
  error,
  retry,
  data,
  meta,
  page,
  onPage,
  children,
}: {
  isPending: boolean;
  error: unknown;
  retry: () => void;
  data: T[];
  meta: ApiMeta;
  page: number;
  onPage: (page: number) => void;
  children: (items: T[]) => ReactNode;
}) {
  if (isPending) {
    return (
      <div aria-busy="true" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-52 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={retry} />;
  if (data.length === 0) {
    return (
      <EmptyState
        title="Nothing saved yet"
        description="Tap the heart on a meal or store to save it here."
      />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {children(data)}
      <Pagination
        meta={{
          page: meta.page ?? page,
          totalPages: meta.totalPages ?? 1,
          total: meta.total,
        }}
        onPageChange={onPage}
        disabled={false}
      />
    </div>
  );
}
