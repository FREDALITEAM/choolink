"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useRef, useState } from "react";
import { VendorCard } from "@/components/shared/VendorCard";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { api } from "@/lib/api/client";
import type { VendorCardDto } from "@/lib/api/types/marketplace";
import { marketKeys } from "./hooks";

const PAGE_SIZE = 12;

export function VendorsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const openNow = params.get("openNow") === "true";
  const [text, setText] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function apply(next: { q: string; openNow: boolean }) {
    const search = new URLSearchParams();
    if (next.q) search.set("q", next.q);
    if (next.openNow) search.set("openNow", "true");
    const query = search.toString();
    router.push((query ? `${pathname}?${query}` : pathname) as Route, { scroll: false });
  }

  const vendors = useInfiniteQuery({
    queryKey: marketKeys.vendors(`${q}|${openNow}`),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<VendorCardDto[]>("marketplace/vendors", {
        query: { q, openNow: openNow ? "true" : "", page: pageParam, limit: PAGE_SIZE },
        signal,
      }),
    getNextPageParam: (last) => {
      const { page = 1, totalPages = 1 } = last.meta ?? {};
      return page < totalPages ? page + 1 : undefined;
    },
  });
  const items = vendors.data?.pages.flatMap((page) => page.data) ?? [];
  const filtered = Boolean(q) || openNow;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Vendors
      </h1>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <form
          role="search"
          aria-label="Search vendors"
          onSubmit={(event) => {
            event.preventDefault();
            if (timer.current) clearTimeout(timer.current);
            apply({ q: text.trim(), openNow });
          }}
          className="relative flex-1 md:max-w-md"
        >
          <label htmlFor="vendor-search" className="sr-only">
            Search vendors
          </label>
          <Search
            size={20}
            strokeWidth={1.75}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
          />
          <input
            id="vendor-search"
            type="search"
            name="q"
            value={text}
            autoComplete="off"
            placeholder="Search by name or area"
            onChange={(event) => {
              const value = event.target.value;
              setText(value);
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => apply({ q: value.trim(), openNow }), 500);
            }}
            className="h-11 w-full rounded-lg border border-line bg-white pr-3 pl-10 text-[15px] text-ink placeholder:text-ink-muted focus-visible:border-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none"
          />
        </form>
        <label className="flex items-center gap-2 text-[15px] font-semibold text-navy">
          <Switch
            checked={openNow}
            onCheckedChange={(checked) => apply({ q, openNow: checked })}
            aria-label="Open now"
          />
          Open now
        </label>
      </div>

      {vendors.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <p role="status" className="text-[15px] font-semibold text-navy">
            Finding vendors…
          </p>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
        </div>
      ) : vendors.isError ? (
        <ErrorState
          error={vendors.error}
          onRetry={() => void vendors.refetch()}
          retrying={vendors.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No vendors found"
          description={
            filtered
              ? "Try a different search, or include vendors that are closed."
              : "No vendors are taking orders yet."
          }
          action={
            filtered ? (
              <Button
                variant="outline"
                onClick={() => {
                  setText("");
                  apply({ q: "", openNow: false });
                }}
              >
                Clear search
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <h2 className="sr-only">Vendors</h2>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((vendor) => (
              <li key={vendor.id}>
                <VendorCard vendor={vendor} />
              </li>
            ))}
          </ul>
          {vendors.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                variant="outline"
                loading={vendors.isFetchingNextPage}
                loadingLabel="Loading more…"
                onClick={() => void vendors.fetchNextPage()}
              >
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
