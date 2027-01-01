"use client";

import type { Route } from "next";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { RotateCw, Search, SlidersHorizontal, UtensilsCrossed, X } from "lucide-react";
import { MealGrid } from "@/components/customer/MealCards";
import { FoodCardSkeleton } from "@/components/shared/FoodCard";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api/client";
import type { CardDto, CategoryDto } from "@/lib/api/types/marketplace";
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

function ExploreCategoryRail({ categories }: { categories: CategoryDto[] }) {
  const viewport = useRef<HTMLDivElement>(null);
  const firstList = useRef<HTMLUListElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; lastX: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pauseReasons = useRef({ hovered: false, held: false, focused: false });
  const [loops, setLoops] = useState(false);
  const [loopHint, setLoopHint] = useState(false);

  useEffect(() => {
    const viewportNode = viewport.current;
    const listNode = firstList.current;
    if (!viewportNode || !listNode) return;

    const measure = () => {
      const next = listNode.scrollWidth > viewportNode.clientWidth + 8;
      setLoops((current) => (current === next ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewportNode);
    observer.observe(listNode);
    return () => observer.disconnect();
  }, [categories]);

  useEffect(
    () => () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  function pauseAnimation() {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    track.current?.getAnimations()[0]?.pause();
  }

  function resumeAnimationAfterScroll() {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      if (Object.values(pauseReasons.current).some(Boolean)) return;
      const element = track.current;
      const viewportNode = viewport.current;
      const width = firstList.current?.getBoundingClientRect().width ?? 0;
      const animation = element?.getAnimations()[0];
      if (!viewportNode || !animation || !width || typeof animation.currentTime !== "number") return;

      const duration = 32000;
      const unwrappedTime = animation.currentTime + (viewportNode.scrollLeft / width) * duration;
      if (unwrappedTime >= duration || unwrappedTime < 0) onLoop();
      animation.currentTime = ((unwrappedTime % duration) + duration) % duration;
      viewportNode.scrollLeft = 0;
      animation.play();
    }, 140);
  }

  function setPauseReason(reason: keyof typeof pauseReasons.current, paused: boolean) {
    pauseReasons.current[reason] = paused;
    if (paused) pauseAnimation();
    else if (!Object.values(pauseReasons.current).some(Boolean)) resumeAnimationAfterScroll();
  }

  function finishDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (drag.current?.moved) {
      dragged.current = true;
      window.setTimeout(() => {
        dragged.current = false;
      }, 100);
    }
    drag.current = null;
    if (event.pointerType === "touch") setPauseReason("held", false);
    else resumeAnimationAfterScroll();
  }

  function onLoop() {
    setLoopHint(true);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setLoopHint(false), 700);
  }

  const chips = (copy: boolean) => (
    <ul
      ref={copy ? undefined : firstList}
      aria-hidden={copy || undefined}
      className="flex w-max shrink-0 items-center gap-2 pr-2"
    >
      {categories.map((category, index) => (
        <li
          key={(copy ? "copy-" : "") + category.id}
          className={copy ? "shrink-0" : "shrink-0 motion-safe:animate-category-chip-in"}
          style={copy ? undefined : { animationDelay: Math.min(index * 28, 196) + "ms" }}
        >
          <Link
            href={("/food/" + category.slug) as Route}
            tabIndex={copy ? -1 : undefined}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-3 text-[13px] leading-5 font-semibold text-navy shadow-card transition-transform duration-150 hover:border-gold/70 hover:bg-gold-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <span className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-gold-100 text-navy">
              {category.imageUrl ? (
                <Image
                  src={category.imageUrl}
                  alt=""
                  fill
                  sizes="28px"
                  unoptimized
                  className="object-cover"
                />
              ) : (
                <UtensilsCrossed size={14} strokeWidth={1.7} aria-hidden />
              )}
            </span>
            <span className="max-w-32 truncate">{category.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div
      ref={viewport}
      tabIndex={0}
      role="region"
      aria-label="Food categories. Swipe or scroll horizontally to browse."
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setPauseReason("hovered", true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "touch") setPauseReason("hovered", false);
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") setPauseReason("held", true);
        if (!loops || !event.isPrimary) return;
        pauseAnimation();
        if (event.pointerType === "mouse" && event.button === 0) {
          drag.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            lastX: event.clientX,
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const deltaX = current.lastX - event.clientX;
        current.lastX = event.clientX;
        if (Math.abs(current.startX - event.clientX) > 5) current.moved = true;
        if (current.moved && viewport.current) {
          pauseAnimation();
          event.preventDefault();
          viewport.current.scrollLeft += deltaX;
        }
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClickCapture={(event) => {
        if (dragged.current) {
          event.preventDefault();
          event.stopPropagation();
          dragged.current = false;
        }
      }}
      onWheel={(event) => {
        if (loops && (event.deltaX || event.shiftKey)) {
          pauseAnimation();
          resumeAnimationAfterScroll();
        }
      }}
      onScroll={() => {
        if (!loops) return;
        pauseAnimation();
        resumeAnimationAfterScroll();
      }}
      onFocusCapture={() => setPauseReason("focused", true)}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget))
          setPauseReason("focused", false);
      }}
      className="relative touch-auto overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none [&::-webkit-scrollbar]:hidden"
    >
      <div
        ref={track}
        onAnimationIteration={onLoop}
        className={"flex w-max motion-safe:animate-category-marquee " + (loops ? "" : "[animation:none]")}
      >
        {chips(false)}
        {loops ? <div className="motion-reduce:hidden">{chips(true)}</div> : null}
      </div>
      <span
        aria-hidden
        title="Category list looped"
        className={
          "pointer-events-none absolute right-1 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-gold-700 shadow-sm transition-opacity duration-300 " +
          (loopHint ? "opacity-100" : "opacity-0")
        }
      >
        <RotateCw size={12} strokeWidth={2.25} />
      </span>
    </div>
  );
}
export function ExploreView({ fixedCategory }: Props) {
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
        <section aria-labelledby="explore-title" className="flex min-w-0 flex-col gap-2">
          <h1
            id="explore-title"
            className="text-[18px] leading-6 font-bold tracking-[-0.02em] text-ink sm:text-xl"
          >
            Browse by category
          </h1>
          {categories.data && categories.data.length > 0 ? (
            <ExploreCategoryRail categories={categories.data} />
          ) : categories.isLoading ? (
            <div aria-hidden className="flex gap-2 overflow-hidden pb-1">
              {["w-28", "w-24", "w-32", "w-24"].map((width, index) => (
                <span
                  key={index}
                  className={`h-10 ${width} shrink-0 animate-shimmer rounded-full bg-navy-100`}
                />
              ))}
            </div>
          ) : null}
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
