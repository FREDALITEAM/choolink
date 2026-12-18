"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, Clock3, Plus, RotateCcw, Tag, TriangleAlert } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField, type FieldControlProps } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { useVendor } from "@/features/vendor/VendorContext";
import { marketKeys } from "@/features/marketplace/hooks";
import { useMeals } from "@/features/vendor/hooks";
import type { MealDto } from "@/lib/api/types/marketplace";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { useConfig, useSetting } from "@/lib/config/ConfigProvider";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas, toMoneyString } from "@/lib/format/money";
import { previewDealPrice } from "@/lib/deals/pricing";
import { toast } from "@/lib/toast";

type DealState = "LIVE" | "SCHEDULED" | "WAITING" | "SOLD_OUT" | "ENDED" | "STOPPED";

type DealDto = {
  id: string;
  groupId: string;
  mealId: string;
  mealName: string;
  dealPriceGhs: string;
  regularPriceGhs: string;
  percentOff: number;
  startsAt: string;
  endsAt: string;
  days: number[];
  dailyFrom: string | null;
  dailyTo: string | null;
  maxPortions: number | null;
  portionsSold: number;
  portionsLeft: number | null;
  state: DealState;
};

type DealListResult = {
  data: DealDto[];
  meta?: { page?: unknown; totalPages?: unknown; enabled?: unknown };
};

type DealCreateResult = {
  groupId: string;
  created: DealDto[];
  skipped: { mealId: string; mealName: string; reason: string; message: string }[];
};

type DealCreateBody = {
  mealIds?: string[];
  allMeals?: true;
  dealPriceGhs?: string;
  percentOff?: number;
  startsAt: string;
  endsAt: string;
  days?: number[];
  dailyFrom?: string;
  dailyTo?: string;
  maxPortions?: number;
};

type StopRequest = { dealIds: string[] } | { all: true };
type ConfirmStop = { kind: "selected"; ids: string[] } | { kind: "all" };
type DealField =
  | "meals"
  | "dealPriceGhs"
  | "percentOff"
  | "startsAt"
  | "endsAt"
  | "days"
  | "dailyFrom"
  | "dailyTo"
  | "maxPortions";

type DealFieldError = { field: DealField; message: string };

function DealPickerInput({
  control,
  dataField,
  type,
  value,
  placeholder,
  onChange,
}: {
  control: FieldControlProps;
  dataField?: DealField;
  type: "datetime-local" | "time";
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  let displayValue = placeholder;
  if (value) {
    const parsed = type === "time" ? new Date(`1970-01-01T${value}`) : new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      displayValue =
        type === "time"
          ? parsed.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
          : parsed.toLocaleString(undefined, {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "numeric",
              minute: "2-digit",
            });
    }
  }

  const PickerIcon = type === "time" ? Clock3 : CalendarDays;
  return (
    <div className="relative min-w-0" data-deal-field={dataField}>
      <input
        {...control}
        className="deal-picker-input absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="deal-picker-display flex h-11 min-w-0 w-full items-center gap-2 rounded-lg border border-line bg-white px-3 text-base leading-[22px] text-ink">
        <PickerIcon size={18} className="shrink-0 text-ink-muted" aria-hidden />
        <span className={value ? "min-w-0 truncate" : "min-w-0 truncate text-ink-muted"}>
          {displayValue}
        </span>
      </div>
    </div>
  );
}

function dealFieldFromApi(field?: string): DealField | null {
  const fields: Record<string, DealField> = {
    allmeals: "meals",
    mealids: "meals",
    meals: "meals",
    dealpriceghs: "dealPriceGhs",
    price: "dealPriceGhs",
    percentoff: "percentOff",
    discountpercent: "percentOff",
    startsat: "startsAt",
    endsat: "endsAt",
    days: "days",
    dailyfrom: "dailyFrom",
    dailyto: "dailyTo",
    maxportions: "maxPortions",
  };
  const keys = field?.toLowerCase().split(/[.[\]]+/).filter(Boolean) ?? [];
  for (const key of keys.reverse()) {
    if (fields[key]) return fields[key];
  }
  return null;
}

const DEAL_QUERY = (vendorId: string, scope: "current" | "past", page: number) =>
  ["vendor", vendorId, "deals", scope, page] as const;

const WEEKDAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 7, label: "Sun" },
] as const;

const STATE_STYLE: Record<
  DealState,
  { label: string; tone: "success" | "warning" | "neutral" | "danger" | "info" }
> = {
  LIVE: { label: "Live", tone: "success" },
  SCHEDULED: { label: "Scheduled", tone: "info" },
  WAITING: { label: "Waiting", tone: "warning" },
  SOLD_OUT: { label: "Sold out", tone: "neutral" },
  ENDED: { label: "Ended", tone: "neutral" },
  STOPPED: { label: "Stopped", tone: "danger" },
};

function publicNumber(
  settings: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = settings?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseIso(value: string): string | null {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function DealForm({
  meals,
  minPercent,
  maxPercent,
  maxDays,
  disabled,
  onCreated,
  onCancel,
}: {
  meals: MealDto[];
  minPercent?: number;
  maxPercent?: number;
  maxDays?: number;
  disabled: boolean;
  onCreated: (result: DealCreateResult) => void;
  onCancel: () => void;
}) {
  const [allMeals, setAllMeals] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [priceMode, setPriceMode] = useState<"price" | "percent">("percent");
  const [dealPrice, setDealPrice] = useState("");
  const [percentText, setPercentText] = useState("");
  const [schedule, setSchedule] = useState({ startsAt: "", endsAt: "" });
  const { startsAt, endsAt } = schedule;
  const [days, setDays] = useState<number[]>([]);
  const [dailyFrom, setDailyFrom] = useState("");
  const [dailyTo, setDailyTo] = useState("");
  const [maxPortions, setMaxPortions] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<DealField, string>>>({});
  const [result, setResult] = useState<DealCreateResult | null>(null);
  const availableMeals = useMemo(() => meals.filter((meal) => !meal.isArchived), [meals]);
  const selectedMeals = useMemo(
    () =>
      allMeals ? availableMeals : availableMeals.filter((meal) => selectedIds.includes(meal.id)),
    [allMeals, availableMeals, selectedIds],
  );
  const singleMeal = !allMeals && selectedMeals.length === 1;
  const percentOff = /^\d+$/.test(percentText) ? Number(percentText) : NaN;
  const priceAsMoney = toMoneyString(dealPrice);

  function focusField(field: DealField) {
    window.requestAnimationFrame(() => {
      const container = document.querySelector<HTMLElement>(`[data-deal-field="${field}"]`);
      container?.scrollIntoView({ behavior: "smooth", block: "center" });
      const control = container?.matches("input, button, [tabindex]:not([tabindex='-1'])")
        ? container
        : container?.querySelector<HTMLElement>(
            "input, button, [tabindex]:not([tabindex='-1'])",
          );
      control?.focus({ preventScroll: true });
    });
  }

  function clearFieldError(field: DealField) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function rejectField(field: DealField, message: string) {
    setFormError(message);
    setFieldErrors({ [field]: message });
    focusField(field);
  }

  const mutation = useMutation({
    mutationFn: async (body: DealCreateBody) =>
      (await api.post<DealCreateResult>("vendor/deals", { body })).data,
    onSuccess: (created) => {
      setResult(created);
      setFormError(null);
      onCreated(created);
    },
    onError: (error) => {
      setFormError(errorMessage(error));
      const firstFieldError =
        error instanceof ApiError
          ? error.details
              .map((detail) => {
                const field = dealFieldFromApi(detail.field);
                return field ? { field, message: detail.message } : null;
              })
              .find((detail): detail is DealFieldError => detail !== null)
          : undefined;
      if (firstFieldError) {
        setFieldErrors({ [firstFieldError.field]: firstFieldError.message });
        focusField(firstFieldError.field);
      }
    },
  });

  const rangeHint =
    minPercent !== undefined && maxPercent !== undefined && maxDays !== undefined
      ? `Allowed discount: ${minPercent}%–${maxPercent}% · Maximum length: ${maxDays} days.`
      : null;

  const preview = useMemo(() => {
    if (priceMode === "price") {
      const fixedPrice = priceAsMoney ? ghsToPesewas(priceAsMoney) : null;
      return selectedMeals.map((meal) => ({
        meal,
        price:
          fixedPrice !== null && fixedPrice > 0 && fixedPrice < (ghsToPesewas(meal.priceGhs) ?? 0)
            ? formatGhs(priceAsMoney)
            : null,
      }));
    }
    return selectedMeals.map((meal) => ({
      meal,
      price: Number.isInteger(percentOff)
        ? (() => {
            const price = previewDealPrice(meal.priceGhs, percentOff, minPercent, maxPercent);
            return price ? formatGhs(price) : null;
          })()
        : null,
    }));
  }, [maxPercent, minPercent, priceAsMoney, priceMode, percentOff, selectedMeals]);

  function toggleMeal(id: string, checked: boolean) {
    const next = checked
      ? [...new Set([...selectedIds, id])]
      : selectedIds.filter((mealId) => mealId !== id);
    setSelectedIds(next);
    if (next.length !== 1) setPriceMode("percent");
    setResult(null);
  }

  function toggleDay(day: number, checked: boolean) {
    setDays((current) =>
      checked ? [...new Set([...current, day])].sort() : current.filter((value) => value !== day),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setResult(null);

    if (!allMeals && selectedIds.length === 0) {
      rejectField("meals", "Choose one or more meals, or turn on All my meals.");
      return;
    }
    if (priceMode === "price" && !singleMeal) {
      rejectField(
        "dealPriceGhs",
        "A fixed deal price can only be used for one meal. Choose a percentage for several meals.",
      );
      return;
    }
    if (priceMode === "price" && (!priceAsMoney || (ghsToPesewas(priceAsMoney) ?? 0) <= 0)) {
      rejectField("dealPriceGhs", "Enter a valid deal price.");
      return;
    }
    if (
      priceMode === "percent" &&
      (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 99)
    ) {
      rejectField("percentOff", "Enter a whole-number percentage from 1 to 99.");
      return;
    }
    if (!startsAt) {
      rejectField("startsAt", "Enter a start date.");
      return;
    }
    const startIso = parseIso(startsAt);
    if (!startIso) {
      rejectField("startsAt", "Enter a valid start date.");
      return;
    }
    const endIso = parseIso(endsAt);
    if (!endIso) {
      rejectField("endsAt", "Enter a valid end date.");
      return;
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      rejectField("endsAt", "The end date must be after the start date.");
      return;
    }
    if (Boolean(dailyFrom) !== Boolean(dailyTo)) {
      rejectField(
        dailyFrom ? "dailyTo" : "dailyFrom",
        "Enter both daily start and end hours, or leave both blank.",
      );
      return;
    }
    if (dailyFrom && dailyTo && dailyTo <= dailyFrom) {
      rejectField("dailyTo", "The daily end hour must be later than the start hour.");
      return;
    }
    if (
      maxPortions &&
      (!/^\d+$/.test(maxPortions) || Number(maxPortions) < 1 || Number(maxPortions) > 100_000)
    ) {
      rejectField("maxPortions", "Portion limit must be a whole number from 1 to 100,000.");
      return;
    }

    const body: DealCreateBody = {
      ...(allMeals ? { allMeals: true } : { mealIds: selectedIds }),
      ...(priceMode === "price" ? { dealPriceGhs: priceAsMoney! } : { percentOff }),
      startsAt: startIso,
      endsAt: endIso,
      ...(days.length > 0 ? { days } : {}),
      ...(dailyFrom ? { dailyFrom, dailyTo } : {}),
      ...(maxPortions ? { maxPortions: Number(maxPortions) } : {}),
    };
    await mutation.mutateAsync(body).catch(() => undefined);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="text-gold-700 grid size-11 shrink-0 place-items-center rounded-xl bg-gold-100">
          <Plus size={21} strokeWidth={2} aria-hidden />
        </span>
        <div>
          <h2 className="text-[20px] leading-6 font-bold text-navy">Start a deal</h2>
          <p className="mt-1 text-[14px] leading-5 text-ink-muted">
            Set a temporary lower price for one or more meals.
          </p>
        </div>
      </div>
      <FormAlert tone="info">
        You give this discount from your own price. ChooLink&apos;s commission is worked out on the
        price the customer pays.
      </FormAlert>
      {rangeHint ? (
        <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">{rangeHint}</p>
      ) : null}
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      {result ? (
        <FormAlert tone={result.skipped.length > 0 ? "info" : "success"}>
          {result.created.length} {result.created.length === 1 ? "deal started" : "deals started"}.
          {result.skipped.length > 0 ? (
            <ul className="mt-2 list-disc pl-5">
              {result.skipped.map((item) => (
                <li key={item.mealId}>{item.message}</li>
              ))}
            </ul>
          ) : null}
        </FormAlert>
      ) : null}

      <form
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset
          data-deal-field="meals"
          disabled={disabled || mutation.isPending}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy">Choose meals</legend>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-3">
            <span className="flex flex-col py-2">
              <span className="text-[15px] leading-[22px] font-semibold text-ink">
                All my meals
              </span>
              <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
                Includes every non-archived meal on your menu.
              </span>
            </span>
            <Switch
              checked={allMeals}
              onCheckedChange={(checked) => {
                setAllMeals(checked);
                if (checked) {
                  setSelectedIds([]);
                  setPriceMode("percent");
                }
                setResult(null);
              }}
              aria-label="All my meals"
            />
          </div>
          {!allMeals ? (
            availableMeals.length > 0 ? (
              <div className="grid gap-1 rounded-xl border border-line bg-white p-3 sm:grid-cols-2">
                {availableMeals.map((meal) => (
                  <Checkbox
                    key={meal.id}
                    checked={selectedIds.includes(meal.id)}
                    onCheckedChange={(checked) => toggleMeal(meal.id, checked)}
                    description={formatGhs(meal.priceGhs)}
                    className="rounded-lg px-2 hover:bg-navy-50"
                  >
                    {meal.name}
                  </Checkbox>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-navy-50 px-3 py-4 text-[14px] leading-5 text-ink-muted">
                Add a meal to your menu before starting a deal.
              </p>
            )
          ) : (
            <p className="rounded-xl bg-navy-50 px-3 py-3 text-[14px] leading-5 text-ink-muted">
              This deal will include {availableMeals.length} non-archived{" "}
              {availableMeals.length === 1 ? "meal" : "meals"}.
            </p>
          )}
        </fieldset>

        <fieldset
          disabled={disabled || mutation.isPending}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy">Discount</legend>
          {singleMeal ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={priceMode === "price" ? "primary" : "outline"}
                onClick={() => {
                  setPriceMode("price");
                  clearFieldError("dealPriceGhs");
                  clearFieldError("percentOff");
                }}
              >
                Set a deal price
              </Button>
              <Button
                type="button"
                size="sm"
                variant={priceMode === "percent" ? "primary" : "outline"}
                onClick={() => {
                  setPriceMode("percent");
                  clearFieldError("dealPriceGhs");
                  clearFieldError("percentOff");
                }}
              >
                Set a percentage
              </Button>
            </div>
          ) : null}
          {priceMode === "price" && singleMeal ? (
            <FormField
              label="Deal price"
              help="Enter the exact price customers will pay."
              error={fieldErrors.dealPriceGhs}
              className="scroll-mt-24"
            >
              {(control) => (
                <Input
                  {...control}
                  data-deal-field="dealPriceGhs"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  prefix="GH₵"
                  value={dealPrice}
                  onChange={(event) => {
                    setDealPrice(event.target.value);
                    clearFieldError("dealPriceGhs");
                  }}
                />
              )}
            </FormField>
          ) : (
            <FormField
              label="Percentage off"
              help={rangeHint ?? undefined}
              error={fieldErrors.percentOff}
              className="scroll-mt-24"
            >
              {(control) => (
                <Input
                  {...control}
                  data-deal-field="percentOff"
                  type="number"
                  min="1"
                  max="99"
                  step="1"
                  inputMode="numeric"
                  suffix="%"
                  value={percentText}
                  onChange={(event) => {
                    setPercentText(event.target.value);
                    clearFieldError("percentOff");
                  }}
                />
              )}
            </FormField>
          )}
          {preview.length > 0 ? (
            <div className="bg-gold-50/60 min-w-0 max-w-full overflow-hidden rounded-xl border border-gold/25 p-3">
              <p className="mb-2 text-[13px] font-bold text-navy">Price preview</p>
              <ul className="flex flex-col gap-2">
                {preview.map(({ meal, price }) => (
                  <li
                    key={meal.id}
                    className="grid min-w-0 gap-1 text-[14px] leading-5 sm:flex sm:items-center sm:justify-between sm:gap-3"
                  >
                    <span className="min-w-0 truncate font-medium text-ink">{meal.name}</span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:shrink-0 sm:justify-end sm:text-right">
                      <span className="text-ink-muted line-through">
                        {formatGhs(meal.priceGhs)}
                      </span>
                      <span className="text-gold-700 min-w-0 font-bold [overflow-wrap:anywhere]">
                        {price ?? "No valid price at this discount"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </fieldset>

        <fieldset
          disabled={disabled || mutation.isPending}
          className="grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-line bg-white/80 p-3 sm:grid-cols-2 sm:p-4"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy sm:col-span-2">When</legend>
          <FormField label="Starts" required error={fieldErrors.startsAt}>
            {(control) => (
              <DealPickerInput
                control={{ ...control, "aria-invalid": fieldErrors.startsAt ? true : undefined }}
                dataField="startsAt"
                type="datetime-local"
                value={startsAt}
                placeholder="Choose start date and time"
                onChange={(event) => {
                  setSchedule((current) => ({ ...current, startsAt: event }));
                  clearFieldError("startsAt");
                }}
              />
            )}
          </FormField>
          <FormField label="Ends" required error={fieldErrors.endsAt}>
            {(control) => (
              <DealPickerInput
                control={{ ...control, "aria-invalid": fieldErrors.endsAt ? true : undefined }}
                dataField="endsAt"
                type="datetime-local"
                value={endsAt}
                placeholder="Choose end date and time"
                onChange={(event) => {
                  setSchedule((current) => ({ ...current, endsAt: event }));
                  clearFieldError("endsAt");
                }}
              />
            )}
          </FormField>
          <div className="rounded-lg bg-navy-50/70 p-3 sm:col-span-2" data-deal-field="days">
            <p className="mb-2 text-[14px] font-semibold text-ink">Optional weekdays</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {WEEKDAYS.map(({ day, label }) => (
                <Checkbox
                  key={day}
                  checked={days.includes(day)}
                  onCheckedChange={(checked) => toggleDay(day, checked)}
                  className="min-h-9 items-center py-1"
                >
                  {label}
                </Checkbox>
              ))}
            </div>
            <p className="mt-1 text-[12px] leading-4 text-ink-muted">
              Leave all days unchecked to run every day.
            </p>
          </div>
          <div className="min-w-0 rounded-lg bg-navy-50/70 p-3 sm:col-span-2">
            <div className="mb-3">
              <p className="text-[14px] font-semibold text-ink">Daily time window</p>
              <p className="text-[12px] leading-4 text-ink-muted">
                Optional. Set both hours, or leave both blank.
              </p>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-2" data-deal-field="dailyFrom">
                <FormField label="Daily from (Ghana time)" error={fieldErrors.dailyFrom}>
                  {(control) => (
                    <DealPickerInput
                      control={{
                        ...control,
                        "aria-invalid": fieldErrors.dailyFrom ? true : undefined,
                      }}
                      type="time"
                      value={dailyFrom}
                      placeholder="Choose start time"
                      onChange={(value) => {
                        setDailyFrom(value);
                        clearFieldError("dailyFrom");
                      }}
                    />
                  )}
                </FormField>
                {dailyFrom ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      setDailyFrom("");
                      clearFieldError("dailyFrom");
                    }}
                  >
                    <RotateCcw size={15} aria-hidden />
                    Clear time
                  </Button>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col gap-2" data-deal-field="dailyTo">
                <FormField label="Daily to (Ghana time)" error={fieldErrors.dailyTo}>
                  {(control) => (
                    <DealPickerInput
                      control={{
                        ...control,
                        "aria-invalid": fieldErrors.dailyTo ? true : undefined,
                      }}
                      type="time"
                      value={dailyTo}
                      placeholder="Choose end time"
                      onChange={(value) => {
                        setDailyTo(value);
                        clearFieldError("dailyTo");
                      }}
                    />
                  )}
                </FormField>
                {dailyTo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      setDailyTo("");
                      clearFieldError("dailyTo");
                    }}
                  >
                    <RotateCcw size={15} aria-hidden />
                    Clear time
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset
          disabled={disabled || mutation.isPending}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy">Order limit</legend>
          <FormField
            label="Limit portions"
            help="Optional. Leave blank for no portion limit."
            error={fieldErrors.maxPortions}
            className="scroll-mt-24"
          >
            {(control) => (
              <Input
                {...control}
                data-deal-field="maxPortions"
                type="number"
                min="1"
                max="100000"
                step="1"
                inputMode="numeric"
                placeholder="For example, 20"
                value={maxPortions}
                onChange={(event) => {
                  setMaxPortions(event.target.value);
                  clearFieldError("maxPortions");
                }}
              />
            )}
          </FormField>
        </fieldset>

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={onCancel}
          >
            Close
          </Button>
          <Button
            type="submit"
            size="lg"
            loading={mutation.isPending}
            loadingLabel="Starting deal…"
            disabled={disabled || availableMeals.length === 0}
          >
            <Tag size={18} strokeWidth={1.8} aria-hidden />
            Start deal
          </Button>
        </div>
      </form>
    </div>
  );
}

function DealRow({
  deal,
  selected,
  onSelect,
}: {
  deal: DealDto;
  selected: boolean;
  onSelect: (checked: boolean) => void;
}) {
  const state = STATE_STYLE[deal.state];
  return (
    <Card className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
      {deal.state === "LIVE" || deal.state === "SCHEDULED" || deal.state === "WAITING" ? (
        <Checkbox checked={selected} onCheckedChange={onSelect} className="min-h-7 p-0">
          <span className="sr-only">Select {deal.mealName}</span>
        </Checkbox>
      ) : null}
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="text-gold-700 grid size-16 shrink-0 place-items-center rounded-xl bg-gold-100">
          <Tag size={22} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="line-clamp-2 text-[15px] leading-5 font-bold text-navy">
              {deal.mealName}
            </h3>
            <Badge tone={state.tone}>{state.label}</Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[14px] leading-5">
            <span className="text-gold-700 font-bold">{formatGhs(deal.dealPriceGhs)}</span>
            <span className="text-ink-muted line-through">{formatGhs(deal.regularPriceGhs)}</span>
            <span className="font-semibold text-navy">−{deal.percentOff}%</span>
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] leading-4 text-ink-muted">
            <span className="inline-flex items-center gap-1">
              <Clock3 size={13} aria-hidden />
              {formatDateTime(deal.startsAt)} – {formatDateTime(deal.endsAt)}
            </span>
            {deal.days.length < 7 ? (
              <span>
                {deal.days
                  .map((day) => WEEKDAYS[day - 1]?.label)
                  .filter(Boolean)
                  .join(", ")}
              </span>
            ) : null}
          </p>
          {deal.dailyFrom && deal.dailyTo ? (
            <p className="mt-1 text-[12px] leading-4 text-ink-muted">
              Daily, {deal.dailyFrom}–{deal.dailyTo} Ghana time
            </p>
          ) : null}
          <p className="mt-1 text-[12px] leading-4 text-ink-muted">
            {deal.portionsSold} sold
            {deal.maxPortions === null
              ? " · No portion limit"
              : ` · ${deal.portionsLeft ?? 0} left of ${deal.maxPortions}`}
          </p>
          {deal.state === "WAITING" ? (
            <p className="mt-1 flex items-center gap-1 text-[12px] leading-4 font-semibold text-warning">
              <TriangleAlert size={13} aria-hidden />
              Not in its days/hours right now
            </p>
          ) : null}
        </div>
      </div>
      {deal.state === "LIVE" ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-50 px-2.5 py-1 text-[12px] font-semibold text-success">
          <Check size={14} aria-hidden />
          Live now
        </span>
      ) : null}
    </Card>
  );
}

export function DealsView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { active } = useVendor();
  const config = useConfig();
  const enabled = useSetting("deals.enabled", false);
  const mealsQuery = useMeals(active.id);
  const [scope, setScope] = useState<"current" | "past">("current");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmStop, setConfirmStop] = useState<ConfirmStop | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dealFormOpen, setDealFormOpen] = useState(false);
  const listQuery = useQuery({
    queryKey: DEAL_QUERY(active.id, scope, page),
    enabled,
    queryFn: async ({ signal }): Promise<DealListResult> => {
      const result = await api.get<DealDto[]>("vendor/deals", {
        query: { scope, page, limit: 20 },
        signal,
      });
      return { data: result.data, meta: result.meta };
    },
    staleTime: 15_000,
  });
  const stopMutation = useMutation({
    mutationFn: async (body: StopRequest) =>
      (await api.post<{ stopped: number }>("vendor/deals/stop", { body })).data,
    onSuccess: async (result) => {
      setActionError(null);
      setSelectedIds([]);
      setConfirmStop(null);
      toast.success(
        `${result.stopped} ${result.stopped === 1 ? "deal stopped" : "deals stopped"}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deals"] }),
        queryClient.invalidateQueries({ queryKey: marketKeys.all }),
      ]);
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  useEffect(() => {
    if (!enabled) router.replace("/vendor");
  }, [enabled, router]);

  const settings = config?.settings;
  const minPercent = publicNumber(settings, "deals.min_discount_percent");
  const maxPercent = publicNumber(settings, "deals.max_discount_percent");
  const maxDays = publicNumber(settings, "deals.max_days");
  const deals = listQuery.data?.data ?? [];
  const activeDeals = deals.filter((deal) => ["LIVE", "SCHEDULED", "WAITING"].includes(deal.state));
  const allCurrentSelected =
    activeDeals.length > 0 && activeDeals.every((deal) => selectedIds.includes(deal.id));
  const totalPages =
    typeof listQuery.data?.meta?.totalPages === "number" && listQuery.data.meta.totalPages > 0
      ? listQuery.data.meta.totalPages
      : 1;
  const apiEnabled = listQuery.data?.meta?.enabled;

  if (!enabled) return null;

  const header = (
    <>
      <VendorPageHeader
        title="Deals"
        description="Offer a temporary lower price to bring in orders during a slow day."
      />
      <p className="-mt-3 text-[13px] leading-[18px] text-ink-muted">
        Deals can&apos;t be edited. Stop a deal and start a new one to change it.
      </p>
    </>
  );
  const dealDialog =
    apiEnabled === false ? null : (
      <Dialog
        open={dealFormOpen}
        onOpenChange={setDealFormOpen}
        title="Start a deal"
        description="Set a temporary lower price for one or more meals."
        hideHeader
        className="max-h-[calc(100dvh-0.5rem)] w-[calc(100vw-0.5rem)] max-w-3xl gap-2 overflow-x-hidden p-2 sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:gap-4 sm:p-4"
      >
        <DealForm
          meals={mealsQuery.data ?? []}
          minPercent={minPercent}
          maxPercent={maxPercent}
          maxDays={maxDays}
          disabled={mealsQuery.isError || mealsQuery.isPending}
          onCancel={() => setDealFormOpen(false)}
          onCreated={async () => {
            setDealFormOpen(false);
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deals"] }),
              queryClient.invalidateQueries({ queryKey: marketKeys.all }),
            ]);
          }}
        />
      </Dialog>
    );

  function changeScope(nextScope: string) {
    setScope(nextScope === "past" ? "past" : "current");
    setPage(1);
    setSelectedIds([]);
    setActionError(null);
  }

  async function stopConfirmed() {
    if (!confirmStop) return;
    const body: StopRequest =
      confirmStop.kind === "all" ? { all: true } : { dealIds: confirmStop.ids };
    await stopMutation.mutateAsync(body).catch(() => undefined);
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {header}

      {listQuery.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : listQuery.isError ? (
        <>
          <ErrorState
            error={listQuery.error}
            onRetry={() => void listQuery.refetch()}
            retrying={listQuery.isFetching}
          />
        </>
      ) : apiEnabled === false ? (
        <FormAlert tone="info">Deals are switched off by ChooLink right now.</FormAlert>
      ) : (
        <>
          <section aria-labelledby="deal-list-heading" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-gold-700 mb-1 text-[12px] leading-4 font-bold tracking-[0.12em] uppercase">
                  Your deals
                </p>
                <h2 id="deal-list-heading" className="text-[20px] leading-6 font-bold text-navy">
                  Manage prices
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="md" onClick={() => setDealFormOpen(true)}>
                  <Plus size={18} strokeWidth={1.8} aria-hidden />
                  Start a deal
                </Button>
                {scope === "current" && activeDeals.length > 0 ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={selectedIds.length === 0 || stopMutation.isPending}
                      onClick={() => setConfirmStop({ kind: "selected", ids: selectedIds })}
                    >
                      Stop selected{selectedIds.length ? ` (${selectedIds.length})` : ""}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={stopMutation.isPending}
                      onClick={() => setConfirmStop({ kind: "all" })}
                    >
                      Stop all
                    </Button>
                  </>
                ) : null}
              </div>
            </div>

            {actionError ? <FormAlert>{actionError}</FormAlert> : null}
            <div aria-label="Deal history filters" className="flex gap-1 border-b border-line">
              {[
                { value: "current", label: "Running & coming" },
                { value: "past", label: "Past" },
              ].map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={scope === tab.value}
                  className={`relative inline-flex h-11 items-center px-4 text-[15px] leading-5 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none ${
                    scope === tab.value
                      ? "text-navy after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-gold"
                      : "text-ink-muted hover:text-navy"
                  }`}
                  onClick={() => changeScope(tab.value)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {scope === "current" && activeDeals.length > 0 ? (
              <Checkbox
                checked={allCurrentSelected}
                onCheckedChange={(checked) =>
                  setSelectedIds(checked ? activeDeals.map((deal) => deal.id) : [])
                }
                className="min-h-9 py-1"
              >
                Select all deals on this page
              </Checkbox>
            ) : null}
            {deals.length === 0 ? (
              <EmptyState
                title={scope === "current" ? "No running or upcoming deals" : "No past deals"}
                description={
                  scope === "current"
                  ? "Choose Start a deal whenever you want to offer a lower price."
                    : "Deals that have ended or been stopped will appear here."
                }
              />
            ) : (
              <ul className="flex flex-col gap-3">
                {deals.map((deal) => (
                  <li key={deal.id}>
                    <DealRow
                      deal={deal}
                      selected={selectedIds.includes(deal.id)}
                      onSelect={(checked) =>
                        setSelectedIds((current) =>
                          checked
                            ? [...new Set([...current, deal.id])]
                            : current.filter((id) => id !== deal.id),
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            {totalPages > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || listQuery.isFetching}
                  onClick={() => {
                    setPage((current) => Math.max(1, current - 1));
                    setSelectedIds([]);
                  }}
                >
                  Previous
                </Button>
                <span className="text-[13px] font-medium text-ink-muted">
                  Page {page} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || listQuery.isFetching}
                  onClick={() => {
                    setPage((current) => Math.min(totalPages, current + 1));
                    setSelectedIds([]);
                  }}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </section>

          {mealsQuery.isError ? (
            <ErrorState
              error={mealsQuery.error}
              onRetry={() => void mealsQuery.refetch()}
              retrying={mealsQuery.isFetching}
            />
          ) : null}
        </>
      )}

      {dealDialog}
      <ConfirmDialog
        open={confirmStop !== null}
        onOpenChange={(open) => {
          if (!open && !stopMutation.isPending) setConfirmStop(null);
        }}
        title={confirmStop?.kind === "all" ? "Stop all current deals?" : "Stop selected deals?"}
        description="Orders already placed keep their price."
        confirmLabel="Stop deal"
        onConfirm={() => void stopConfirmed()}
        destructive
        loading={stopMutation.isPending}
        loadingLabel="Stopping…"
      />
    </div>
  );
}
