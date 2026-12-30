"use client";

import type { Route } from "next";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal, UtensilsCrossed, X } from "lucide-react";
import { MealGrid } from "@/components/customer/MealCards";
import { FoodCardSkeleton } from "@/components/shared/FoodCard";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api/client";
import type { CardDto } from "@/lib/api/types/marketplace";
import { formatGhs } from "@/lib/format/money";
import {
  EMPTY_FILTERS,
  activeFilterKeys,
  filtersToParams,
  parseFilters,
  type MealFilters,
} from "./filters";
import { FilterPanel } from "./FilterPanel";
import { marketKeys, useCategories } from "./hooks";

const PAGE_SIZE = 20;

type Props = {
  title: string;
  /** Set on /categories/[slug]: the category is fixed and its field is hidden. */
  fixedCategory?: { id: string; name: string };
};

function SearchBox({
  initial,
  onSearch,
  onSearchDebounced,
}: {
  initial: string;
  onSearch: (q: string) => void;
  onSearchDebounced: (q: string) => void;
}) {
  const [text, setText] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <form
      role="search"
      aria-label="Search meals"
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        onSearch(text.trim());
      }}
      className="relative"
    >
      <label htmlFor="explore-search" className="sr-only">
        Search meals and vendors
      </label>
      <Search
        size={20}
        strokeWidth={1.75}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
      />
      <input
        id="explore-search"
        type="search"
        name="q"
        value={text}
        autoComplete="off"
        placeholder="Search meals and vendors"
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => onSearchDebounced(value.trim()), 500);
        }}
        className="h-11 w-full rounded-lg border border-line bg-white pr-3 pl-10 text-[15px] text-ink placeholder:text-ink-muted focus-visible:border-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none"
      />
    </form>
  );
}

export function ExploreView({ title, fixedCategory }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const urlFilters = parseFilters(new URLSearchParams(searchKey));
  const [optimisticFilters, setOptimisticFilters] = useState<{
    searchKey: string;
    value: MealFilters;
  } | null>(null);
  const fixedCategoryId = fixedCategory?.id;
  const currentFilters = fixedCategory
    ? { ...urlFilters, categoryId: fixedCategoryId ?? "" }
    : urlFilters;
  const filters: MealFilters =
    optimisticFilters?.searchKey === searchKey ? optimisticFilters.value : currentFilters;
  const filtersRef = useRef(filters);
  useEffect(() => {
    const current = parseFilters(new URLSearchParams(searchKey));
    filtersRef.current = fixedCategoryId ? { ...current, categoryId: fixedCategoryId } : current;
  }, [searchKey, fixedCategoryId]);
  const categories = useCategories();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<MealFilters>(filters);

  function apply(next: MealFilters, history: "push" | "replace" = "push") {
    const immediate = fixedCategory ? { ...next, categoryId: fixedCategory.id } : next;
    filtersRef.current = immediate;
    setOptimisticFilters({ searchKey, value: immediate });
    const params = filtersToParams(
      fixedCategory ? { ...filtersRef.current, categoryId: "" } : filtersRef.current,
    );
    const query = params.toString();
    const href = (query ? `${pathname}?${query}` : pathname) as Route;
    if (history === "replace") {
      router.replace(href, { scroll: false });
    } else {
      router.push(href, { scroll: false });
    }
  }

  const apiQuery = (f: MealFilters, page: number, limit: number) => ({
    q: f.q,
    categoryId: f.categoryId,
    town: f.town,
    minPriceGhs: f.minPriceGhs,
    maxPriceGhs: f.maxPriceGhs,
    pickup: f.pickup ? "true" : "",
    delivery: f.delivery ? "true" : "",
    availableOnly: f.availableOnly ? "true" : "",
    sort: f.sort,
    page,
    limit,
  });

  const listKey =
    filtersToParams(filters).toString() + (fixedCategory ? `#${fixedCategory.id}` : "");
  const meals = useInfiniteQuery({
    queryKey: marketKeys.meals(listKey),
    initialPageParam: 1,
    queryFn: async ({ pageParam, signal }) =>
      api.get<CardDto[]>("marketplace/meals", {
        query: apiQuery(filters, pageParam, PAGE_SIZE),
        signal,
      }),
    getNextPageParam: (last) => {
      const { page = 1, totalPages = 1 } = last.meta ?? {};
      return page < totalPages ? page + 1 : undefined;
    },
  });

  const draftKey =
    filtersToParams(draft).toString() + (fixedCategory ? `#${fixedCategory.id}` : "");
  const draftCount = useQuery({
    queryKey: marketKeys.count(draftKey),
    enabled: sheetOpen,
    placeholderData: (previous) => previous,
    queryFn: async ({ signal }) =>
      (
        await api.get<CardDto[]>("marketplace/meals", {
          query: apiQuery(fixedCategory ? { ...draft, categoryId: fixedCategory.id } : draft, 1, 1),
          signal,
        })
      ).meta?.total ?? 0,
  });

  // Infinite scroll: the sentinel loads the next page when it nears the screen. The button below is the fallback.
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = meals;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = meals.data?.pages.flatMap((page) => page.data) ?? [];
  const total = meals.data?.pages[0]?.meta?.total ?? 0;
  const ignore = fixedCategory ? (["categoryId"] as const) : [];
  const active = activeFilterKeys(filters, ignore);
  const chipLabel = (key: keyof MealFilters): string => {
    switch (key) {
      case "categoryId":
        return categories.data?.find((c) => c.id === filters.categoryId)?.name ?? "Category";
      case "town":
        return filters.town;
      case "minPriceGhs":
        return `From ${formatGhs(filters.minPriceGhs)}`;
      case "maxPriceGhs":
        return `Up to ${formatGhs(filters.maxPriceGhs)}`;
      case "pickup":
        return "Pickup";
      case "delivery":
        return "Delivery";
      default:
        return "Available now";
    }
  };
  const clearAll = () => apply({ ...EMPTY_FILTERS, q: filters.q, sort: filters.sort });

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      {!fixedCategory ? (
        <section
          aria-labelledby="explore-title"
          className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid p-4 text-white shadow-raised sm:p-6 md:rounded-3xl md:p-8"
        >
          <div
            aria-hidden
            className="animate-hero-float pointer-events-none absolute -top-24 -right-14 size-72 rounded-full bg-gold/15 blur-3xl"
          />
          <div
            aria-hidden
            className="animate-hero-float-slow pointer-events-none absolute -top-32 -right-20 size-80 rounded-full border border-white/10 md:size-96"
          />
          <div
            aria-hidden
            className="animate-hero-float pointer-events-none absolute -top-16 -right-4 hidden size-64 rounded-full border border-gold/20 md:block"
          />
          <div className="relative z-10 flex flex-col gap-3.5 sm:gap-5 md:max-w-3xl">
            <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase sm:py-1.5 sm:text-[12px]">
              <UtensilsCrossed size={14} strokeWidth={1.8} aria-hidden />
              Made nearby, ready to discover
            </p>
            <div className="flex flex-col gap-1.5 sm:gap-2">
              <h1
                id="explore-title"
                className="text-[26px] leading-[1.1] font-extrabold tracking-[-0.03em] text-white sm:text-[36px] md:text-[42px]"
              >
                {title === "Explore" ? "Find your next favourite." : title}
              </h1>
              <p className="max-w-2xl text-[13px] leading-[19px] text-white/80 sm:text-[15px] sm:leading-[22px]">
                Browse meals from local vendors, then filter by what works for you.
              </p>
            </div>
            {categories.data && categories.data.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h2 className="text-[13px] leading-[18px] font-semibold text-white/75">
                  Browse by category
                </h2>
                <ul className="flex snap-x [scrollbar-width:none] gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden">
                  {categories.data.slice(0, 8).map((category) => (
                    <li key={category.id} className="shrink-0 snap-start">
                      <Link
                        href={`/food/${category.slug}` as Route}
                        className="inline-flex h-12 min-w-32 items-center gap-2 rounded-full border border-white/20 bg-white/10 py-1 pr-4 pl-1 text-[13px] leading-[18px] font-semibold text-white transition-colors hover:border-gold/70 hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                      >
                        <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-navy-mid text-gold">
                          {category.imageUrl ? (
                            <Image
                              src={category.imageUrl}
                              alt=""
                              fill
                              sizes="36px"
                              unoptimized
                              className="object-cover"
                            />
                          ) : (
                            <UtensilsCrossed size={16} strokeWidth={1.7} aria-hidden />
                          )}
                        </span>
                        <span className="max-w-32 truncate">{category.name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          <span
            aria-hidden
            className="pointer-events-none absolute right-10 bottom-5 hidden text-gold/20 md:block"
          >
            <UtensilsCrossed size={120} strokeWidth={0.75} />
          </span>
        </section>
      ) : null}

      <div className="flex flex-col gap-4 md:flex-row md:gap-8">
        <aside aria-label="Filters" className="hidden w-64 shrink-0 md:block">
          <div
            className={`sticky top-24 flex flex-col gap-4 ${
              fixedCategory ? "rounded-2xl border border-line bg-white p-5 shadow-card" : ""
            }`}
          >
            <div className="flex flex-col gap-1">
              <h2 className="text-[18px] leading-6 font-bold text-navy">Filters</h2>
              {fixedCategory ? (
                <p className="text-[13px] leading-[18px] text-ink-muted">
                  Narrow down what sounds good.
                </p>
              ) : null}
            </div>
            <FilterPanel value={filters} onChange={apply} hideCategory={Boolean(fixedCategory)} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div
            className={`flex gap-2 ${
              fixedCategory ? "rounded-2xl border border-line bg-white p-3 shadow-card sm:p-4" : ""
            }`}
          >
            <div className="flex-1">
              <SearchBox
                key={filters.q}
                initial={filters.q}
                onSearch={(q) => apply({ ...filtersRef.current, q })}
                onSearchDebounced={(q) => apply({ ...filtersRef.current, q }, "replace")}
              />
            </div>
            <Button
              variant="outline"
              className="md:hidden"
              onClick={() => {
                setDraft(filters);
                setSheetOpen(true);
              }}
            >
              <SlidersHorizontal size={18} strokeWidth={1.75} aria-hidden />
              Filters{active.length > 0 ? ` (${active.length})` : ""}
            </Button>
          </div>

          {active.length > 0 ? (
            <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
              {active.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() =>
                      apply({ ...filters, [key]: typeof filters[key] === "boolean" ? false : "" })
                    }
                    aria-label={`Remove filter: ${chipLabel(key)}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-navy-100 pr-2 pl-3 text-[13px] font-semibold text-navy hover:bg-navy-100/70 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                  >
                    <span className="max-w-48 truncate whitespace-nowrap">{chipLabel(key)}</span>
                    <X size={16} strokeWidth={1.75} aria-hidden />
                  </button>
                </li>
              ))}
              <li>
                <Button variant="link" onClick={clearAll}>
                  Clear all
                </Button>
              </li>
            </ul>
          ) : null}

          {meals.isPending ? (
            <div
              aria-busy="true"
              className={`flex flex-col gap-4 ${
                fixedCategory
                  ? "rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5"
                  : ""
              }`}
            >
              <p role="status" className="text-[15px] font-semibold text-navy">
                Finding something delicious…
              </p>
              <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                  <li key={i}>
                    <FoodCardSkeleton />
                  </li>
                ))}
              </ul>
            </div>
          ) : meals.isError ? (
            <ErrorState
              error={meals.error}
              onRetry={() => void meals.refetch()}
              retrying={meals.isFetching}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="No meals match"
              description={
                active.length > 0 || filters.q
                  ? "Try removing a filter or searching for something else."
                  : "Nothing is on the menu yet. Please check back soon."
              }
              action={
                active.length > 0 || filters.q ? (
                  <Button
                    variant="outline"
                    onClick={() => apply({ ...EMPTY_FILTERS, sort: filters.sort })}
                  >
                    Clear filters
                  </Button>
                ) : fixedCategory ? (
                  <Button asChild variant="outline">
                    <Link href={"/explore" as Route}>Explore all meals</Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div
              className={`flex flex-col gap-4 ${
                fixedCategory
                  ? "rounded-2xl border border-line bg-white p-4 shadow-card sm:gap-5 sm:p-5"
                  : ""
              }`}
            >
              <div className="flex items-end justify-between gap-3 border-b border-line pb-3">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-[18px] leading-6 font-bold text-navy">
                    {fixedCategory ? `Explore ${fixedCategory.name}` : "Meals"}
                  </h2>
                  <p
                    aria-live="polite"
                    className="text-[13px] leading-[18px] font-medium text-ink-muted tabular-nums"
                  >
                    {total} {total === 1 ? "meal" : "meals"} to explore
                  </p>
                </div>
                {fixedCategory ? (
                  <span className="hidden text-[13px] leading-[18px] font-semibold text-navy sm:inline">
                    Fresh finds, local favourites
                  </span>
                ) : null}
              </div>
              <h2 className="sr-only">Meals</h2>
              <MealGrid meals={items} priorityCount={4} />
              <div ref={sentinel} aria-hidden className="h-px" />
              {meals.hasNextPage ? (
                <div className="flex justify-center pt-1">
                  <Button
                    variant="outline"
                    loading={meals.isFetchingNextPage}
                    loadingLabel="Loading more…"
                    onClick={() => void meals.fetchNextPage()}
                  >
                    Load more
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <Sheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Filters"
        footer={
          <Button
            size="lg"
            fullWidth
            onClick={() => {
              apply({ ...draft, q: filters.q });
              setSheetOpen(false);
            }}
          >
            {draftCount.data === undefined
              ? "Apply"
              : `Apply · ${draftCount.data} ${draftCount.data === 1 ? "result" : "results"}`}
          </Button>
        }
      >
        <FilterPanel value={draft} onChange={setDraft} hideCategory={Boolean(fixedCategory)} />
        <div className="pt-4 pb-2">
          <Button
            variant="ghost"
            fullWidth
            onClick={() => setDraft({ ...EMPTY_FILTERS, q: filters.q })}
          >
            Reset filters
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
