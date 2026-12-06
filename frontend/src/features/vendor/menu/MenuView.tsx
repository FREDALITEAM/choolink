"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { ChevronRight, Plus, Search } from "lucide-react";
import { FoodImage } from "@/components/shared/FoodImage";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import type { MealDto } from "@/lib/api/types/marketplace";
import { formatGhs } from "@/lib/format/money";
import { useVendor } from "../VendorContext";
import { useArchiveMeal, useMealAvailability, useMeals } from "../hooks";

export const mealEditHref = (id: string) => `/vendor/menu/${id}` as Route;
const ALL = "all";
const NONE = "none";

function MealRow({ meal }: { meal: MealDto }) {
  const { active } = useVendor();
  const setAvailable = useMealAvailability(active.id);
  const archive = useArchiveMeal(active.id);
  const switchId = `available-${meal.id}`;
  const soldOutExtras = meal.extras.filter(
    (extra) => !extra.isAvailable || extra.options.every((option) => !option.isAvailable),
  ).length;

  return (
    <Card className="flex items-center gap-3 border-navy-100 p-3 transition-colors hover:border-gold/50">
      <Link
        href={mealEditHref(meal.id)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
      >
        <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-navy-50">
          <FoodImage src={meal.images[0]?.cardUrl ?? meal.images[0]?.url} sizes="64px" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-1 text-[15px] leading-5 font-semibold text-navy">
            {meal.name}
          </span>
          <span className="text-[15px] leading-5 font-bold text-ink tabular-nums">
            {formatGhs(meal.priceGhs)}
          </span>
          <span className="line-clamp-1 text-[13px] leading-[18px] text-ink-muted">
            {meal.categoryName ?? "No category"}
            {meal.extras.length > 0
              ? ` · ${meal.extras.length} extra${meal.extras.length === 1 ? "" : "s"}`
              : ""}
            {soldOutExtras > 0 ? ` (${soldOutExtras} sold out)` : ""}
            {meal.images.length === 0 ? " · no photo" : ""}
          </span>
        </div>
        <ChevronRight
          size={18}
          strokeWidth={1.75}
          aria-hidden
          className="shrink-0 text-ink-muted"
        />
      </Link>
      {meal.isArchived ? (
        <Button
          variant="outline"
          size="sm"
          loading={archive.isPending && archive.variables?.id === meal.id}
          loadingLabel="Restoring…"
          onClick={() =>
            void archive.mutateAsync({ id: meal.id, restore: true }).catch(() => undefined)
          }
        >
          Restore
        </Button>
      ) : (
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          <Switch
            id={switchId}
            checked={meal.isAvailable}
            onCheckedChange={(isAvailable) => setAvailable({ meal, isAvailable })}
            aria-label={`${meal.name} available`}
          />
          <span aria-hidden className="text-[12px] leading-4 font-semibold text-ink-muted">
            {meal.isAvailable ? "Available" : "Sold out"}
          </span>
        </div>
      )}
    </Card>
  );
}

function MealList({ meals, empty }: { meals: MealDto[]; empty: React.ReactNode }) {
  if (meals.length === 0) return <>{empty}</>;
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {meals.map((meal) => (
        <li key={meal.id}>
          <MealRow meal={meal} />
        </li>
      ))}
    </ul>
  );
}

export function MenuView() {
  const { active } = useVendor();
  const query = useMeals(active.id);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(ALL);

  const addButton = (
    <Button asChild>
      <Link href={"/vendor/menu/new" as Route}>
        <Plus size={18} strokeWidth={2} aria-hidden />
        Add meal
      </Link>
    </Button>
  );

  const header = (
    <VendorPageHeader
      title="Your menu"
      description="Keep your meals fresh, available, and ready for customers to discover."
      action={addButton}
    />
  );

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div aria-busy="true" className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-22 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }

  const meals = query.data;
  const categories = [
    ...new Map(
      meals
        .filter((m) => !m.isArchived)
        .map((m) => [m.categoryId ?? NONE, m.categoryName ?? "No category"]),
    ),
  ];
  const term = search.trim().toLowerCase();
  const matches = (m: MealDto) =>
    (!term || m.name.toLowerCase().includes(term)) &&
    (category === ALL || (m.categoryId ?? NONE) === category);
  const live = meals.filter((m) => !m.isArchived);
  const archived = meals.filter((m) => m.isArchived);

  if (live.length === 0 && archived.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <EmptyState
          title="Your menu is empty"
          description="Add your first meal with a price and a good photo. Customers see it once your store is live."
          action={addButton}
        />
      </div>
    );
  }

  const noMatch = (
    <EmptyState
      title="No meals match"
      description="Try another name or category."
      action={
        <Button
          variant="outline"
          onClick={() => {
            setSearch("");
            setCategory(ALL);
          }}
        >
          Clear search
        </Button>
      }
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {header}
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 shadow-card sm:flex-row sm:p-4">
        <div className="relative flex-1">
          <label htmlFor="menu-search" className="sr-only">
            Search your menu
          </label>
          <Search
            size={18}
            strokeWidth={1.75}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
          />
          <Input
            id="menu-search"
            type="search"
            className="pl-10"
            placeholder="Search your menu"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="sm:w-56">
          <label htmlFor="menu-category" className="sr-only">
            Category
          </label>
          <Select
            id="menu-category"
            value={category}
            onValueChange={setCategory}
            options={[
              { value: ALL, label: "All categories" },
              ...categories.map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      </div>
      <Tabs
        label="Menu lists"
        items={[
          {
            value: "live",
            label: `On the menu (${live.length})`,
            content: (
              <MealList
                meals={live.filter(matches)}
                empty={
                  live.length === 0 ? (
                    <EmptyState
                      title="No meals on the menu"
                      description="Add a meal, or restore one from the archive."
                      action={addButton}
                    />
                  ) : (
                    noMatch
                  )
                }
              />
            ),
          },
          {
            value: "archived",
            label: `Archived (${archived.length})`,
            content: (
              <MealList
                meals={archived.filter(matches)}
                empty={
                  archived.length === 0 ? (
                    <EmptyState
                      title="Nothing archived"
                      description="Meals you archive are kept here and can be restored."
                    />
                  ) : (
                    noMatch
                  )
                }
              />
            ),
          },
        ]}
      />
    </div>
  );
}
