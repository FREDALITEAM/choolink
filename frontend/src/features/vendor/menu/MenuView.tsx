"use client";

import Link from "next/link";
import type { Route } from "next";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckSquare, ChevronRight, Plus, Search, Square } from "lucide-react";
import { FoodImage } from "@/components/shared/FoodImage";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { useSetting } from "@/lib/config/ConfigProvider";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { CategoryDto, MealDto } from "@/lib/api/types/marketplace";
import { formatGhs } from "@/lib/format/money";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";
import { vendorKeys, useArchiveMeal, useCategories, useMealAvailability, useMeals } from "../hooks";

export const mealEditHref = (id: string) => `/vendor/menu/${id}` as Route;
const ALL = "all";
const NONE = "none";
const EMPTY_SELECTION = new Set<string>();

type BulkAction =
  | "SET_AVAILABLE"
  | "SET_SOLD_OUT"
  | "ARCHIVE"
  | "RESTORE"
  | "MOVE_CATEGORY"
  | "PRICE_PERCENT"
  | "SET_STOCK"
  | "STOP_STOCK";

type BulkResult = {
  changed: number;
  changedMealIds: string[];
  skipped: { mealId: string; mealName: string; reason: string; message: string }[];
};

function BulkMenuActions({
  vendorId,
  meals,
  categories,
  categoriesError,
  stockTracking,
  selected,
  onSelectionChange,
}: {
  vendorId: string;
  meals: MealDto[];
  categories: CategoryDto[];
  categoriesError: string | null;
  stockTracking: boolean;
  selected: Set<string>;
  onSelectionChange: (selection: Set<string>) => void;
}) {
  const queryClient = useQueryClient();
  const [action, setAction] = useState<BulkAction>("SET_AVAILABLE");
  const [categoryId, setCategoryId] = useState(NONE);
  const [percent, setPercent] = useState("");
  const [stockQuantity, setStockQuantity] = useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const selectedMeals = meals.filter((meal) => selected.has(meal.id));
  const eligibleMeals = meals.filter((meal) =>
    action === "RESTORE" ? meal.isArchived : !meal.isArchived,
  );
  const allSelected =
    selected.size === eligibleMeals.length && eligibleMeals.every((meal) => selected.has(meal.id));
  const hasSelection = selected.size > 0;
  const percentValue = Number(percent);
  const stockValue = Number(stockQuantity);
  const priceValid =
    percent.trim() !== "" &&
    /^\-?\d+$/.test(percent) &&
    percentValue >= -50 &&
    percentValue <= 100 &&
    percentValue !== 0;
  const stockValid =
    stockQuantity.trim() !== "" &&
    /^\d+$/.test(stockQuantity) &&
    stockValue >= 0 &&
    stockValue <= 100000;
  const valid =
    action === "MOVE_CATEGORY"
      ? !categoriesError &&
        (categoryId === NONE || categories.some((category) => category.id === categoryId))
      : action === "PRICE_PERCENT"
        ? priceValid
        : action === "SET_STOCK"
          ? stockTracking && stockValid
          : true;
  const actionLabels: Record<BulkAction, string> = {
    SET_AVAILABLE: "Set available",
    SET_SOLD_OUT: "Set sold out",
    ARCHIVE: "Archive",
    RESTORE: "Restore",
    MOVE_CATEGORY: "Move category",
    PRICE_PERCENT: "Change prices by %",
    SET_STOCK: "Set portions left",
    STOP_STOCK: "Stop counting stock",
  };
  const actionOptions = Object.entries(actionLabels)
    .filter(([value]) => stockTracking || (value !== "SET_STOCK" && value !== "STOP_STOCK"))
    .map(([value, label]) => ({ value, label }));

  async function apply() {
    if (!hasSelection || !valid || pending) return;
    setPending(true);
    setErrorMessage(null);
    try {
      const eligibleMeals = meals.filter((meal) =>
        action === "RESTORE" ? meal.isArchived : !meal.isArchived,
      );
      const allMeals =
        selected.size === eligibleMeals.length &&
        eligibleMeals.every((meal) => selected.has(meal.id));
      const body = {
        ...(allMeals ? { allMeals: true as const } : { mealIds: [...selected] }),
        action,
        ...(action === "MOVE_CATEGORY"
          ? { categoryId: categoryId === NONE ? null : categoryId }
          : {}),
        ...(action === "PRICE_PERCENT" ? { percent: percentValue } : {}),
        ...(action === "SET_STOCK" ? { stockQuantity: stockValue } : {}),
      };
      const response = await api.post<BulkResult>("vendor/meals/bulk", { body });
      setResult(response.data);
      onSelectionChange(
        new Set([...selected].filter((id) => !response.data.changedMealIds.includes(id))),
      );
      void queryClient.invalidateQueries({ queryKey: vendorKeys.meals(vendorId) });
      toast.success(
        `${response.data.changed} meal${response.data.changed === 1 ? "" : "s"} changed.`,
      );
      setConfirmationOpen(false);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "The menu could not be updated.");
    } finally {
      setPending(false);
    }
  }

  function submit() {
    if (action === "ARCHIVE" || action === "PRICE_PERCENT") setConfirmationOpen(true);
    else void apply();
  }

  const percentDescription =
    percentValue > 0
      ? `Increase prices by ${percentValue}%.`
      : `Decrease prices by ${Math.abs(percentValue)}%.`;
  const confirmationDescription =
    action === "ARCHIVE"
      ? `Archive ${selectedMeals.length} selected meal${selectedMeals.length === 1 ? "" : "s"}? You can restore them later.`
      : `${percentDescription} This will update ${selectedMeals.length} selected meal${selectedMeals.length === 1 ? "" : "s"}.`;

  return (
    <div className="flex flex-col gap-3">
      {hasSelection ? (
        <Card className="flex flex-col gap-3 border-navy/15 bg-navy-50/60 p-3 md:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[14px] leading-5 font-semibold text-navy" aria-live="polite">
              {selected.size} meal{selected.size === 1 ? "" : "s"} selected
              {allSelected ? " · all menu meals" : ""}
            </p>
            <Button variant="ghost" size="sm" onClick={() => onSelectionChange(new Set())}>
              Clear selection
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="bulk-menu-action">
                Bulk action
              </label>
              <Select
                id="bulk-menu-action"
                value={action}
                onValueChange={(value) => setAction(value as BulkAction)}
                options={actionOptions}
              />
              {action === "MOVE_CATEGORY" ? (
                <div className="flex-1">
                  <label className="sr-only" htmlFor="bulk-menu-category">
                    Move to category
                  </label>
                  <Select
                    id="bulk-menu-category"
                    value={categoryId}
                    onValueChange={setCategoryId}
                    options={[
                      { value: NONE, label: "No category" },
                      ...categories.map((category) => ({
                        value: category.id,
                        label: category.name,
                      })),
                    ]}
                  />
                </div>
              ) : null}
              {action === "PRICE_PERCENT" ? (
                <label className="flex min-w-32 items-center gap-2">
                  <span className="sr-only">Price change percentage</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={-50}
                    max={100}
                    step={1}
                    value={percent}
                    onChange={(event) => setPercent(event.target.value)}
                    aria-label="Price change percentage"
                    aria-invalid={Boolean(percent) && !priceValid}
                    placeholder="e.g. 10"
                  />
                  <span className="font-semibold text-ink-muted">%</span>
                </label>
              ) : null}
              {action === "SET_STOCK" ? (
                <label className="min-w-36">
                  <span className="sr-only">Portions left</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100000}
                    step={1}
                    value={stockQuantity}
                    onChange={(event) => setStockQuantity(event.target.value)}
                    aria-label="Portions left"
                    aria-invalid={Boolean(stockQuantity) && !stockValid}
                    placeholder="Portions left"
                  />
                </label>
              ) : null}
              {action === "SET_STOCK" || action === "STOP_STOCK" ? (
                <span className="self-center text-[12px] leading-[18px] text-ink-muted">
                  Changes portion counts on each selected meal.
                </span>
              ) : null}
            </div>
            <Button onClick={submit} disabled={!valid || pending} loading={pending}>
              Apply to {selected.size}
            </Button>
          </div>
          {action === "PRICE_PERCENT" && !priceValid && percent ? (
            <p className="text-[13px] leading-[18px] text-danger">
              Enter a whole number from -50 to 100, excluding 0.
            </p>
          ) : null}
          {action === "PRICE_PERCENT" ? (
            <p className="text-[12px] leading-[18px] text-ink-muted">
              Prices are rounded to the nearest GH₵0.10.
            </p>
          ) : null}
          {action === "SET_STOCK" && !stockValid && stockQuantity ? (
            <p className="text-[13px] leading-[18px] text-danger">
              Enter a whole number from 0 to 100,000.
            </p>
          ) : null}
          {action === "MOVE_CATEGORY" && categoriesError ? (
            <FormAlert>{categoriesError}</FormAlert>
          ) : null}
          {errorMessage ? <FormAlert>{errorMessage}</FormAlert> : null}
        </Card>
      ) : null}
      {result ? (
        <Card className="flex flex-col gap-2 border-success/20 bg-success-50/40 p-3 md:p-4">
          <p role="status" className="font-semibold text-success">
            {result.changed} meal{result.changed === 1 ? "" : "s"} changed
          </p>
          {result.skipped.length > 0 ? (
            <div>
              <p className="text-[14px] font-semibold text-ink">{result.skipped.length} skipped:</p>
              <ul className="mt-1 flex flex-col gap-1">
                {result.skipped.map((item, index) => {
                  const mealName =
                    item.mealName ??
                    meals.find((meal) => meal.id === item.mealId)?.name ??
                    item.mealId;
                  return (
                    <li
                      key={`${item.mealId}-${index}`}
                      className="text-[13px] leading-[18px] text-ink-muted"
                    >
                      <span className="font-semibold text-ink">{mealName}:</span> {item.message}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}
      <ConfirmDialog
        open={confirmationOpen}
        onOpenChange={setConfirmationOpen}
        title={action === "ARCHIVE" ? "Archive selected meals?" : "Change selected prices?"}
        description={confirmationDescription}
        confirmLabel={action === "ARCHIVE" ? "Archive meals" : "Confirm price change"}
        destructive={action === "ARCHIVE"}
        onConfirm={() => void apply()}
        loading={pending}
        loadingLabel="Updating…"
      />
    </div>
  );
}

function MealRow({
  meal,
  selected,
  onSelect,
  stockTracking,
}: {
  meal: MealDto;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  stockTracking: boolean;
}) {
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
            {stockTracking && meal.stockQuantity != null
              ? ` · ${meal.stockQuantity} portions left`
              : ""}
          </span>
          {stockTracking && meal.soldOutBySystem ? (
            <span className="mt-1 inline-flex w-fit items-center rounded-full bg-danger-50 px-2 py-0.5 text-[12px] leading-4 font-semibold text-danger">
              Sold out (ran out)
            </span>
          ) : null}
        </div>
        <ChevronRight
          size={18}
          strokeWidth={1.75}
          aria-hidden
          className="shrink-0 text-ink-muted"
        />
      </Link>
      <label className="flex size-11 shrink-0 items-center justify-center rounded-lg focus-within:ring-2 focus-within:ring-gold">
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => onSelect(meal.id, event.target.checked)}
          aria-label={`Select ${meal.name}`}
          className="size-5 accent-navy"
        />
      </label>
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
            disabled={stockTracking && meal.stockQuantity === 0 && !meal.isAvailable}
            onCheckedChange={(isAvailable) => setAvailable({ meal, isAvailable })}
            aria-label={`${meal.name} available`}
          />
          <span aria-hidden className="text-[12px] leading-4 font-semibold text-ink-muted">
            {stockTracking && meal.soldOutBySystem
              ? "Sold out (ran out)"
              : meal.isAvailable
                ? "Available"
                : "Sold out"}
          </span>
        </div>
      )}
    </Card>
  );
}

function MealList({
  meals,
  empty,
  selected,
  onSelect,
  stockTracking,
}: {
  meals: MealDto[];
  empty: React.ReactNode;
  selected: Set<string>;
  onSelect: (id: string, selected: boolean) => void;
  stockTracking: boolean;
}) {
  if (meals.length === 0) return <>{empty}</>;
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {meals.map((meal) => (
        <li key={meal.id}>
          <MealRow
            meal={meal}
            selected={selected.has(meal.id)}
            onSelect={onSelect}
            stockTracking={stockTracking}
          />
        </li>
      ))}
    </ul>
  );
}

export function MenuView() {
  const { active } = useVendor();
  const query = useMeals(active.id);
  const categoriesQuery = useCategories();
  const stockTracking = useSetting("menu.stock_tracking", false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(ALL);
  const [tab, setTab] = useState("live");
  const [selectionState, setSelectionState] = useState(() => ({
    vendorId: active.id,
    ids: new Set<string>(),
  }));
  const selected = selectionState.vendorId === active.id ? selectionState.ids : EMPTY_SELECTION;

  function updateSelection(next: Set<string> | ((current: Set<string>) => Set<string>)) {
    setSelectionState((current) => {
      const currentIds = current.vendorId === active.id ? current.ids : new Set<string>();
      return {
        vendorId: active.id,
        ids: typeof next === "function" ? next(currentIds) : next,
      };
    });
  }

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
  const visibleMeals = (tab === "live" ? live : archived).filter(matches);
  const allVisibleSelected =
    visibleMeals.length > 0 && visibleMeals.every((meal) => selected.has(meal.id));

  function setMealSelected(id: string, checked: boolean) {
    updateSelection((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleVisibleSelection() {
    updateSelection((current) => {
      const next = new Set(current);
      for (const meal of visibleMeals) {
        if (allVisibleSelected) next.delete(meal.id);
        else next.add(meal.id);
      }
      return next;
    });
  }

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
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={toggleVisibleSelection}
            disabled={visibleMeals.length === 0}
          >
            {allVisibleSelected ? (
              <CheckSquare size={18} strokeWidth={1.75} aria-hidden />
            ) : (
              <Square size={18} strokeWidth={1.75} aria-hidden />
            )}
            {allVisibleSelected ? "Clear visible selection" : "Select all visible meals"}
          </Button>
          <span className="text-[13px] leading-[18px] text-ink-muted">
            Select meals to make menu changes in one step.
          </span>
        </div>
        <BulkMenuActions
          vendorId={active.id}
          meals={meals}
          categories={categoriesQuery.data ?? []}
          categoriesError={categoriesQuery.error ? errorMessage(categoriesQuery.error) : null}
          stockTracking={stockTracking}
          selected={selected}
          onSelectionChange={updateSelection}
        />
      </div>
      <Tabs
        label="Menu lists"
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "live",
            label: `On the menu (${live.length})`,
            content: (
              <MealList
                meals={visibleMeals}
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
                selected={selected}
                onSelect={setMealSelected}
                stockTracking={stockTracking}
              />
            ),
          },
          {
            value: "archived",
            label: `Archived (${archived.length})`,
            content: (
              <MealList
                meals={visibleMeals}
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
                selected={selected}
                onSelect={setMealSelected}
                stockTracking={stockTracking}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
