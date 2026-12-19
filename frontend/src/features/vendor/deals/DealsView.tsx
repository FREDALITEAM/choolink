"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Clock3, Plus, RotateCcw, Tag, TriangleAlert } from "lucide-react";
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
import { localDateTimeValue, previewDealPrice } from "@/lib/deals/pricing";
import { toast } from "@/lib/toast";

type DealState = "LIVE" | "SCHEDULED" | "WAITING" | "SOLD_OUT" | "ENDED" | "STOPPED";

type DealDto = {
  id: string;
  name: string;
  discount: {
    percentOff: number | null;
    dealPriceGhs: string | null;
    allMeals: boolean;
  };
  startsAt: string;
  endsAt: string;
  days: number[];
  dailyFrom: string | null;
  dailyTo: string | null;
  maxPortionsPerMeal: number | null;
  mealCount: number;
  activeMealCount: number;
  portionsSold: number;
  previewMeals: string[];
  canEdit: boolean;
  canRerun: boolean;
  rerunOf: string | null;
  state: DealState;
  meals?: DealMealDto[];
};

type DealMealDto = {
  id: string;
  mealName: string;
  dealPriceGhs: string;
  regularPriceGhs: string;
  percentOff: number;
  portionsSold: number;
  portionsLeft: number | null;
  state: DealState;
};

type DealListResult = {
  data: DealDto[];
  meta?: { page?: number; totalPages?: number; enabled?: boolean };
};

type DealCreateResult = {
  groupId: string;
  deal: DealDto;
  created: DealMealDto[];
  skipped: { mealId: string; mealName: string; reason: string; message: string }[];
};

type DealCreateBody = {
  name?: string;
  mealIds?: string[];
  allMeals?: true;
  dealPriceGhs?: string;
  percentOff?: number;
  startsAt?: string;
  endsAt: string;
  days?: number[];
  dailyFrom?: string;
  dailyTo?: string;
  maxPortions?: number;
};

type StopRequest = { groupId: string } | { dealIds: string[] } | { all: true };
type ConfirmStop =
  | { kind: "group"; id: string; name: string }
  | { kind: "meal"; id: string; name: string }
  | { kind: "all" };
type DealField =
  | "name"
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
  disabled,
}: {
  control: FieldControlProps;
  dataField?: DealField;
  type: "datetime-local" | "time";
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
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

  function openPicker() {
    const input = inputRef.current;
    if (!input || disabled) return;

    if (typeof input.showPicker === "function") {
      input.showPicker();
    } else {
      input.focus();
      input.click();
    }
  }

  return (
    <div className="relative min-w-0" data-deal-field={dataField}>
      <input
        ref={inputRef}
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none absolute h-px w-px opacity-0"
        type={type}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        {...control}
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className="deal-picker-display flex h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-line bg-white px-3 text-left text-base leading-[22px] text-ink hover:border-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        <PickerIcon size={18} className="shrink-0 text-ink-muted" aria-hidden />
        <span className={value ? "min-w-0 truncate" : "min-w-0 truncate text-ink-muted"}>
          {displayValue}
        </span>
      </button>
    </div>
  );
}

function dealFieldFromApi(field?: string): DealField | null {
  const fields: Record<string, DealField> = {
    name: "name",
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
    addmealids: "meals",
  };
  const keys =
    field
      ?.toLowerCase()
      .split(/[.[\]]+/)
      .filter(Boolean) ?? [];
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

const WEEKDAY_NAMES: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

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

function exceedsMaxDuration(startsAt: number, endsAt: number, maxDays?: number) {
  return maxDays !== undefined && maxDays > 0 && endsAt - startsAt > maxDays * 24 * 60 * 60 * 1000;
}

function formatScheduleTime(value: string) {
  const time = new Date(`1970-01-01T${value}`);
  if (Number.isNaN(time.getTime())) return null;
  return new Intl.DateTimeFormat("en-GH", {
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
}

function formatScheduleSummary(
  startsAt: string,
  endsAt: string,
  days: number[],
  dailyFrom: string,
  dailyTo: string,
) {
  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;
  const includeYear = startDate.getFullYear() !== endDate.getFullYear();
  const dateOptions: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  };
  const dateFormatter = new Intl.DateTimeFormat("en-GB", dateOptions);
  const start = dateFormatter.format(startDate);
  const end = dateFormatter.format(endDate);

  const selectedDays = [...new Set(days)].sort((a, b) => a - b);
  const selectedDayNames = selectedDays
    .map((day) => WEEKDAY_NAMES[day])
    .filter((day): day is string => day !== undefined)
    .map((day) => `${day}s`);
  const selectedDayPhrase =
    selectedDayNames.length > 1
      ? `${selectedDayNames.slice(0, -1).join(", ")}, and ${selectedDayNames.at(-1)}`
      : selectedDayNames[0];
  const daySummary =
    selectedDayNames.length === 0 || selectedDayNames.length === WEEKDAYS.length
      ? "Every day"
      : `On ${selectedDayPhrase}`;

  const from = dailyFrom ? formatScheduleTime(dailyFrom) : null;
  const to = dailyTo ? formatScheduleTime(dailyTo) : null;
  const hours =
    from && to
      ? `, ${from} to ${to} Ghana time`
      : dailyFrom || dailyTo
        ? ", choose both daily hours to complete the schedule"
        : "";
  return `${daySummary}, from ${start} to ${end}${hours}.`;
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
  const [name, setName] = useState("");
  const [priceMode, setPriceMode] = useState<"price" | "percent">("percent");
  const [dealPrice, setDealPrice] = useState("");
  const [percentText, setPercentText] = useState("");
  const [schedule, setSchedule] = useState({
    startsAt: localDateTimeValue(new Date()),
    endsAt: "",
  });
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
        : container?.querySelector<HTMLElement>("input, button, [tabindex]:not([tabindex='-1'])");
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

  const rangeHint = [
    minPercent !== undefined && maxPercent !== undefined
      ? `Allowed discount: ${minPercent}%–${maxPercent}%.`
      : null,
    maxDays !== undefined ? `Maximum length: ${maxDays} days.` : null,
  ]
    .filter(Boolean)
    .join(" ");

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
      (!Number.isInteger(percentOff) ||
        minPercent === undefined ||
        maxPercent === undefined ||
        percentOff < minPercent ||
        percentOff > maxPercent)
    ) {
      rejectField(
        "percentOff",
        minPercent !== undefined && maxPercent !== undefined
          ? `Enter a whole-number percentage from ${minPercent} to ${maxPercent}.`
          : "The allowed discount range is unavailable. Refresh and try again.",
      );
      return;
    }
    if (name.trim() && (name.trim().length < 2 || name.trim().length > 60)) {
      rejectField("name", "A deal name must be between 2 and 60 characters.");
      return;
    }
    const startIso = startsAt ? parseIso(startsAt) : null;
    if (startsAt && !startIso) {
      rejectField("startsAt", "Enter a valid start date.");
      return;
    }
    const endIso = parseIso(endsAt);
    if (!endIso) {
      rejectField("endsAt", "Enter a valid end date.");
      return;
    }
    if (Date.parse(endIso) <= (startIso ? Date.parse(startIso) : Date.now())) {
      rejectField("endsAt", "The end date must be after the start date.");
      return;
    }
    if (
      exceedsMaxDuration(startIso ? Date.parse(startIso) : Date.now(), Date.parse(endIso), maxDays)
    ) {
      rejectField("endsAt", `A deal can run for up to ${maxDays} days.`);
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
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(startIso ? { startsAt: startIso } : {}),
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
        <p className="rounded-lg border border-line bg-navy-50/60 px-3 py-2 text-[13px] leading-[18px] font-semibold text-ink-muted">
          {rangeHint}
        </p>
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

      <form className="flex min-w-0 flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4">
          <legend className="mb-1 text-[15px] font-bold text-navy">
            Deal name <span className="font-medium text-ink-muted">Optional</span>
          </legend>
          <FormField
            label="Deal name"
            labelClassName="sr-only"
            help="Give this group of meals a name. Leave it blank for an automatic name."
            error={fieldErrors.name}
          >
            {(control) => (
              <Input
                {...control}
                data-deal-field="name"
                maxLength={60}
                placeholder="For example, Lunch specials"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  clearFieldError("name");
                }}
              />
            )}
          </FormField>
        </fieldset>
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
                  min={minPercent}
                  max={maxPercent}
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
            <div className="bg-gold-50/60 max-w-full min-w-0 overflow-hidden rounded-xl border border-gold/25 p-3">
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
          <legend className="mb-1 text-[15px] font-bold text-navy sm:col-span-2">Dates</legend>
          <p className="text-[13px] leading-[18px] text-ink-muted sm:col-span-2">
            These dates set how long the deal lasts.
          </p>
          <FormField label="Starts" hint="Leave blank to start now" error={fieldErrors.startsAt}>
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
        </fieldset>

        <fieldset
          disabled={disabled || mutation.isPending}
          className="grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-line bg-white/80 p-3 sm:grid-cols-2 sm:p-4"
          data-deal-field="days"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy sm:col-span-2">
            Repeat only on certain days <span className="font-medium text-ink-muted">Optional</span>
          </legend>
          <p className="text-[13px] leading-[18px] text-ink-muted sm:col-span-2">
            For a deal that repeats every week. If you only want one day, just pick that day in the
            dates above.
          </p>
          <div className="rounded-lg bg-navy-50/70 p-3 sm:col-span-2">
            <p className="mb-2 text-[14px] font-semibold text-ink">Weekdays</p>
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
          <p className="rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-5 text-ink sm:col-span-2">
            {formatScheduleSummary(startsAt, endsAt, days, dailyFrom, dailyTo) ??
              "Choose start and end dates to preview the schedule."}
          </p>
        </fieldset>

        <fieldset
          disabled={disabled || mutation.isPending}
          className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/80 p-3 sm:p-4"
        >
          <legend className="mb-1 text-[15px] font-bold text-navy">Order limit</legend>
          <FormField
            label="Limit per meal"
            help="The first N portions of EACH meal. Leave blank for no limit."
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
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onCancel}>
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

function DealRow({ deal, onOpen }: { deal: DealDto; onOpen: () => void }) {
  const state = STATE_STYLE[deal.state];
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full min-w-0 flex-col gap-3 p-3 text-left transition-colors hover:bg-navy-50/50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none sm:flex-row sm:items-center sm:p-4"
      >
        <div className="text-gold-700 grid size-16 shrink-0 place-items-center rounded-xl bg-gold-100">
          <Tag size={22} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="line-clamp-2 text-[15px] leading-5 font-bold text-navy">{deal.name}</h3>
            <Badge tone={state.tone}>{state.label}</Badge>
            {deal.discount.allMeals ? <Badge tone="neutral">All meals</Badge> : null}
          </div>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[14px] leading-5">
            {deal.discount.percentOff !== null ? (
              <span className="text-gold-700 font-bold">{deal.discount.percentOff}% off</span>
            ) : deal.discount.dealPriceGhs ? (
              <span className="text-gold-700 font-bold">
                Deal price {formatGhs(deal.discount.dealPriceGhs)}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-[13px] leading-[18px] text-ink">
            {deal.previewMeals.join(", ")}
            {deal.mealCount > deal.previewMeals.length
              ? ` +${deal.mealCount - deal.previewMeals.length}`
              : ""}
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
            {deal.activeMealCount} of {deal.mealCount} meals active · {deal.portionsSold} portions
            sold
            {deal.maxPortionsPerMeal === null
              ? " · No per-meal limit"
              : ` · Limit ${deal.maxPortionsPerMeal} per meal`}
          </p>
          {deal.state === "WAITING" ? (
            <p className="mt-1 flex items-center gap-1 text-[12px] leading-4 font-semibold text-warning">
              <TriangleAlert size={13} aria-hidden />
              Not in its days/hours right now
            </p>
          ) : null}
        </div>
        <span className="shrink-0 text-[13px] font-semibold text-navy">View deal</span>
      </button>
    </Card>
  );
}

type DealPatchBody = {
  name?: string;
  percentOff?: number;
  dealPriceGhs?: string;
  startsAt?: string;
  endsAt?: string;
  days?: number[];
  dailyFrom?: string | null;
  dailyTo?: string | null;
  maxPortions?: number | null;
  addMealIds?: string[];
};

function localDateTimeFromIso(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : localDateTimeValue(date);
}

function DealEditForm({
  deal,
  meals,
  minPercent,
  maxPercent,
  maxDays,
  onSaved,
  onCancel,
}: {
  deal: DealDto;
  meals: MealDto[];
  minPercent?: number;
  maxPercent?: number;
  maxDays?: number;
  onSaved: (deal: DealDto) => void | Promise<void>;
  onCancel: () => void;
}) {
  const initialMeals = deal.meals ?? [];
  const initialPercent = deal.discount.percentOff ?? initialMeals[0]?.percentOff ?? null;
  const fixedPrice = deal.discount.dealPriceGhs;
  const isRunning = deal.state === "LIVE" || deal.state === "WAITING";
  const startLocked = deal.state !== "SCHEDULED";
  const [name, setName] = useState(deal.name);
  const [priceMode, setPriceMode] = useState<"price" | "percent">(fixedPrice ? "price" : "percent");
  const [dealPrice, setDealPrice] = useState(fixedPrice ?? initialMeals[0]?.dealPriceGhs ?? "");
  const [percentText, setPercentText] = useState(initialPercent?.toString() ?? "");
  const [startsAt, setStartsAt] = useState(localDateTimeFromIso(deal.startsAt));
  const [endsAt, setEndsAt] = useState(localDateTimeFromIso(deal.endsAt));
  const [days, setDays] = useState<number[]>(deal.days);
  const [dailyFrom, setDailyFrom] = useState(deal.dailyFrom ?? "");
  const [dailyTo, setDailyTo] = useState(deal.dailyTo ?? "");
  const [maxPortions, setMaxPortions] = useState(deal.maxPortionsPerMeal?.toString() ?? "");
  const [addMealIds, setAddMealIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const percentOff = /^\d+$/.test(percentText) ? Number(percentText) : NaN;
  const priceAsMoney = toMoneyString(dealPrice);
  const addableMeals = meals.filter((meal) => !meal.isArchived);
  const maxSold = Math.max(0, ...initialMeals.map((meal) => meal.portionsSold));

  const mutation = useMutation({
    mutationFn: async (body: DealPatchBody) =>
      (await api.patch<DealDto>(`vendor/deals/${deal.id}`, { body })).data,
    onSuccess: async (updated) => {
      setError(null);
      await onSaved(updated);
    },
    onError: (reason) => setError(errorMessage(reason)),
  });

  function toggleDay(day: number, checked: boolean) {
    setDays((current) =>
      checked ? [...new Set([...current, day])].sort() : current.filter((value) => value !== day),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2 || name.trim().length > 60) {
      setError("A deal name must be between 2 and 60 characters.");
      return;
    }
    if (
      priceMode === "percent" &&
      (!Number.isInteger(percentOff) ||
        minPercent === undefined ||
        maxPercent === undefined ||
        percentOff < minPercent ||
        percentOff > maxPercent)
    ) {
      setError(
        minPercent !== undefined && maxPercent !== undefined
          ? `Enter a whole-number percentage from ${minPercent} to ${maxPercent}.`
          : "The allowed discount range is unavailable. Refresh and try again.",
      );
      return;
    }
    if (priceMode === "price" && (!priceAsMoney || (ghsToPesewas(priceAsMoney) ?? 0) <= 0)) {
      setError("Enter a valid deal price.");
      return;
    }
    const discountChanged =
      priceMode === "percent"
        ? percentOff !== deal.discount.percentOff
        : priceAsMoney !== fixedPrice;
    if (isRunning && discountChanged) {
      const makesAnyMealMoreExpensive =
        priceMode === "percent"
          ? initialMeals.some((meal) => {
              const nextPrice = previewDealPrice(
                meal.regularPriceGhs,
                percentOff,
                minPercent,
                maxPercent,
              );
              const next = nextPrice ? ghsToPesewas(nextPrice) : null;
              const current = ghsToPesewas(meal.dealPriceGhs);
              return next !== null && current !== null && next >= current;
            })
          : initialMeals.some((meal) => {
              const next = priceAsMoney ? ghsToPesewas(priceAsMoney) : null;
              const current = ghsToPesewas(meal.dealPriceGhs);
              return next !== null && current !== null && next >= current;
            });
      if (makesAnyMealMoreExpensive) {
        setError(
          "A running deal's price can only go down. To raise it, stop the deal and run it again.",
        );
        return;
      }
    }
    if (addMealIds.length > 0 && priceMode !== "percent") {
      setError("Choose a percentage discount before adding meals.");
      return;
    }
    const startIso = startsAt ? parseIso(startsAt) : null;
    const endIso = parseIso(endsAt);
    if (!startLocked && startsAt && !startIso) {
      setError("Enter a valid start date.");
      return;
    }
    if (!endIso) {
      setError("Enter a valid end date.");
      return;
    }
    if (Date.parse(endIso) <= (startIso ? Date.parse(startIso) : Date.parse(deal.startsAt))) {
      setError("The end date must be after the start date.");
      return;
    }
    const originalStartIso = new Date(deal.startsAt).toISOString();
    const originalEndIso = new Date(deal.endsAt).toISOString();
    const startChanged = !startLocked && startIso !== null && startIso !== originalStartIso;
    const endChanged = endIso !== originalEndIso;
    if (
      (startChanged || endChanged) &&
      exceedsMaxDuration(
        startChanged && startIso ? Date.parse(startIso) : Date.parse(deal.startsAt),
        Date.parse(endIso),
        maxDays,
      )
    ) {
      setError(`A deal can run for up to ${maxDays} days.`);
      return;
    }
    if (Boolean(dailyFrom) !== Boolean(dailyTo)) {
      setError("Enter both daily start and end hours, or leave both blank.");
      return;
    }
    if (dailyFrom && dailyTo && dailyTo <= dailyFrom) {
      setError("The daily end hour must be later than the start hour.");
      return;
    }
    if (
      maxPortions &&
      (!/^\d+$/.test(maxPortions) ||
        Number(maxPortions) < Math.max(1, maxSold) ||
        Number(maxPortions) > 100_000)
    ) {
      setError(
        maxSold > 0
          ? `The per-meal limit cannot be lower than the ${maxSold} portions already sold by a meal in this deal.`
          : "The per-meal limit must be a whole number from 1 to 100,000.",
      );
      return;
    }

    const body: DealPatchBody = {};
    if (name.trim() !== deal.name) body.name = name.trim();
    if (priceMode === "percent" && percentOff !== deal.discount.percentOff) {
      body.percentOff = percentOff;
    }
    if (priceMode === "price" && priceAsMoney !== fixedPrice) body.dealPriceGhs = priceAsMoney!;
    if (!startLocked && startIso && startIso !== new Date(deal.startsAt).toISOString()) {
      body.startsAt = startIso;
    }
    if (endIso !== new Date(deal.endsAt).toISOString()) body.endsAt = endIso;
    if (days.join(",") !== deal.days.join(",")) body.days = days;
    if (dailyFrom !== (deal.dailyFrom ?? "") || dailyTo !== (deal.dailyTo ?? "")) {
      body.dailyFrom = dailyFrom || null;
      body.dailyTo = dailyTo || null;
    }
    if (maxPortions !== (deal.maxPortionsPerMeal?.toString() ?? "")) {
      body.maxPortions = maxPortions ? Number(maxPortions) : null;
    }
    if (addMealIds.length) body.addMealIds = addMealIds;
    if (Object.keys(body).length === 0) {
      setError("Make at least one change before saving.");
      return;
    }
    await mutation.mutateAsync(body).catch(() => undefined);
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
        <legend className="mb-1 text-[15px] font-bold text-navy">Deal name</legend>
        <FormField label="Deal name" labelClassName="sr-only" required help="2 to 60 characters">
          {(control) => (
            <Input
              {...control}
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
        <legend className="text-[15px] font-bold text-navy">Discount</legend>
        {fixedPrice ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={priceMode === "price" ? "primary" : "outline"}
              onClick={() => setPriceMode("price")}
            >
              Deal price
            </Button>
            <Button
              type="button"
              size="sm"
              variant={priceMode === "percent" ? "primary" : "outline"}
              onClick={() => setPriceMode("percent")}
            >
              Percentage
            </Button>
          </div>
        ) : null}
        {priceMode === "price" ? (
          <FormField label="Deal price" help="The price customers will pay">
            {(control) => (
              <Input
                {...control}
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                prefix="GH₵"
                value={dealPrice}
                onChange={(event) => setDealPrice(event.target.value)}
              />
            )}
          </FormField>
        ) : (
          <FormField
            label="Percentage off"
            help={
              minPercent !== undefined && maxPercent !== undefined
                ? `Allowed discount: ${minPercent}%–${maxPercent}%`
                : undefined
            }
          >
            {(control) => (
              <Input
                {...control}
                type="number"
                min={minPercent}
                max={maxPercent}
                step="1"
                inputMode="numeric"
                suffix="%"
                value={percentText}
                onChange={(event) => setPercentText(event.target.value)}
              />
            )}
          </FormField>
        )}
        {isRunning ? (
          <p className="text-[12px] leading-4 text-ink-muted">
            A running deal can only get cheaper. To raise the price, stop it and run it again.
          </p>
        ) : null}
      </fieldset>
      <fieldset className="grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-line p-3 sm:grid-cols-2 sm:p-4">
        <legend className="text-[15px] font-bold text-navy">Dates</legend>
        <p className="text-[13px] leading-[18px] text-ink-muted sm:col-span-2">
          These dates set how long the deal lasts.
        </p>
        <FormField label="Starts" hint={startLocked ? "Locked after it starts" : undefined}>
          {(control) => (
            <DealPickerInput
              control={control}
              dataField="startsAt"
              type="datetime-local"
              value={startsAt}
              placeholder="Choose start date and time"
              onChange={setStartsAt}
              disabled={startLocked}
            />
          )}
        </FormField>
        <FormField label="Ends" required>
          {(control) => (
            <DealPickerInput
              control={control}
              dataField="endsAt"
              type="datetime-local"
              value={endsAt}
              placeholder="Choose end date and time"
              onChange={setEndsAt}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset
        data-deal-field="days"
        className="grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-line p-3 sm:grid-cols-2 sm:p-4"
      >
        <legend className="text-[15px] font-bold text-navy sm:col-span-2">
          Repeat only on certain days <span className="font-medium text-ink-muted">Optional</span>
        </legend>
        <p className="text-[13px] leading-[18px] text-ink-muted sm:col-span-2">
          For a deal that repeats every week. If you only want one day, just pick that day in the
          dates above.
        </p>
        <div className="rounded-lg bg-navy-50/70 p-3 sm:col-span-2">
          <p className="mb-2 text-[14px] font-semibold text-ink">Weekdays</p>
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
        </div>
        <div className="rounded-lg bg-navy-50/70 p-3 sm:col-span-2">
          <p className="mb-3 text-[14px] font-semibold text-ink">Daily time window</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Daily from (Ghana time)">
              {(control) => (
                <DealPickerInput
                  control={control}
                  type="time"
                  value={dailyFrom}
                  placeholder="Choose start time"
                  onChange={setDailyFrom}
                />
              )}
            </FormField>
            <FormField label="Daily to (Ghana time)">
              {(control) => (
                <DealPickerInput
                  control={control}
                  type="time"
                  value={dailyTo}
                  placeholder="Choose end time"
                  onChange={setDailyTo}
                />
              )}
            </FormField>
          </div>
        </div>
        <p className="rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-5 text-ink sm:col-span-2">
          {formatScheduleSummary(startsAt, endsAt, days, dailyFrom, dailyTo) ??
            "Choose start and end dates to preview the schedule."}
        </p>
      </fieldset>
      <FormField
        label="Limit per meal"
        help="The first N portions of EACH meal. Leave blank for no limit."
      >
        {(control) => (
          <Input
            {...control}
            type="number"
            min={Math.max(1, maxSold)}
            max="100000"
            step="1"
            inputMode="numeric"
            value={maxPortions}
            onChange={(event) => setMaxPortions(event.target.value)}
          />
        )}
      </FormField>
      <fieldset className="rounded-xl border border-line p-3 sm:p-4">
        <legend className="text-[15px] font-bold text-navy">Add meals</legend>
        {fixedPrice ? (
          <p className="text-[13px] leading-[18px] text-ink-muted">
            Switch to a percentage discount before adding meals.
          </p>
        ) : addableMeals.length ? (
          <div className="grid gap-1 sm:grid-cols-2">
            {addableMeals.map((meal) => (
              <Checkbox
                key={meal.id}
                checked={addMealIds.includes(meal.id)}
                disabled={priceMode !== "percent"}
                onCheckedChange={(checked) =>
                  setAddMealIds((current) =>
                    checked
                      ? [...new Set([...current, meal.id])]
                      : current.filter((id) => id !== meal.id),
                  )
                }
              >
                {meal.name}
              </Checkbox>
            ))}
          </div>
        ) : (
          <p className="text-[13px] leading-[18px] text-ink-muted">
            There are no other meals to add.
          </p>
        )}
      </fieldset>
      <p className="text-[12px] leading-4 text-ink-muted">
        {maxDays ? `A deal can run for up to ${maxDays} days. ` : ""}
        Changes to a running price apply to new orders; existing orders keep their price.
      </p>
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} loadingLabel="Saving changes…">
          Save changes
        </Button>
      </div>
    </form>
  );
}

function DealRerunForm({
  deal,
  minPercent,
  maxPercent,
  maxDays,
  onCreated,
  onCancel,
}: {
  deal: DealDto;
  minPercent?: number;
  maxPercent?: number;
  maxDays?: number;
  onCreated: (result: DealCreateResult) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(deal.name);
  const [startsAt, setStartsAt] = useState(localDateTimeValue(new Date()));
  const [endsAt, setEndsAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async (body: { name?: string; startsAt?: string; endsAt: string }) =>
      (await api.post<DealCreateResult>(`vendor/deals/${deal.id}/rerun`, { body })).data,
    onSuccess: async (result) => {
      setError(null);
      await onCreated(result);
    },
    onError: (reason) => setError(errorMessage(reason)),
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (name.trim() && (name.trim().length < 2 || name.trim().length > 60)) {
      setError("A deal name must be between 2 and 60 characters.");
      return;
    }
    const endIso = parseIso(endsAt);
    const startIso = startsAt ? parseIso(startsAt) : null;
    if (!endIso || (startsAt && !startIso)) {
      setError("Enter a valid end date and time.");
      return;
    }
    if (Date.parse(endIso) <= (startIso ? Date.parse(startIso) : Date.now())) {
      setError("The end date must be after the start date.");
      return;
    }
    if (
      exceedsMaxDuration(startIso ? Date.parse(startIso) : Date.now(), Date.parse(endIso), maxDays)
    ) {
      setError(`A deal can run for up to ${maxDays} days.`);
      return;
    }
    await mutation
      .mutateAsync({
        ...(name.trim() && name.trim() !== deal.name ? { name: name.trim() } : {}),
        ...(startIso ? { startsAt: startIso } : {}),
        endsAt: endIso,
      })
      .catch(() => undefined);
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <p className="text-[13px] leading-[18px] text-ink-muted">
        The previous deal’s meals, discount, weekdays, daily hours, and per-meal limit will be
        copied. Only its dates and optional name can change.
      </p>
      <div className="rounded-xl border border-line bg-navy-50/60 p-3 text-[13px] leading-5 text-ink">
        <p>
          <strong>Meals:</strong> {deal.previewMeals.join(", ")}
          {deal.mealCount > deal.previewMeals.length
            ? ` +${deal.mealCount - deal.previewMeals.length}`
            : ""}
        </p>
        <p>
          <strong>Discount:</strong>{" "}
          {deal.discount.percentOff !== null
            ? `${deal.discount.percentOff}% off`
            : `Deal price ${formatGhs(deal.discount.dealPriceGhs ?? "0")}`}
        </p>
        <p>
          <strong>Limit per meal:</strong> {deal.maxPortionsPerMeal ?? "No limit"}
        </p>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
        <legend className="mb-1 text-[15px] font-bold text-navy">
          Deal name <span className="font-medium text-ink-muted">Optional</span>
        </legend>
        <FormField
          label="Deal name"
          labelClassName="sr-only"
          help="Leave blank to keep the current name."
        >
          {(control) => (
            <Input
              {...control}
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
      </fieldset>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <fieldset className="grid gap-4 rounded-xl border border-line p-3 sm:grid-cols-2 sm:p-4">
        <legend className="text-[15px] font-bold text-navy">New dates</legend>
        <p className="text-[13px] leading-[18px] text-ink-muted sm:col-span-2">
          These dates set how long the new deal lasts.
        </p>
        <FormField label="Starts" hint="Leave blank to start now">
          {(control) => (
            <DealPickerInput
              control={control}
              type="datetime-local"
              value={startsAt}
              placeholder="Starts now"
              onChange={setStartsAt}
            />
          )}
        </FormField>
        <FormField label="Ends" required>
          {(control) => (
            <DealPickerInput
              control={control}
              type="datetime-local"
              value={endsAt}
              placeholder="Choose end date and time"
              onChange={setEndsAt}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
        <legend className="text-[15px] font-bold text-navy">Repeat settings (copied)</legend>
        <p className="text-[13px] leading-[18px] text-ink-muted">
          The previous deal&apos;s repeating weekdays and hours are carried over unchanged.
        </p>
        <p className="rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-5 text-ink">
          {formatScheduleSummary(
            startsAt,
            endsAt,
            deal.days,
            deal.dailyFrom ?? "",
            deal.dailyTo ?? "",
          ) ?? "Choose start and end dates to preview the schedule."}
        </p>
      </fieldset>
      {maxDays ? (
        <p className="text-[12px] leading-4 text-ink-muted">Maximum duration: {maxDays} days.</p>
      ) : null}
      {minPercent !== undefined &&
      maxPercent !== undefined &&
      deal.discount.percentOff !== null &&
      (deal.discount.percentOff < minPercent || deal.discount.percentOff > maxPercent) ? (
        <FormAlert>
          The original discount is now outside the current allowed range ({minPercent}%–{maxPercent}
          %). The server will validate whether it can be run again.
        </FormAlert>
      ) : null}
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={mutation.isPending}
          loadingLabel="Starting deal…"
          className="shadow-sm"
        >
          <RotateCcw size={17} strokeWidth={2} aria-hidden />
          Run again
        </Button>
      </div>
    </form>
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
  const [confirmStop, setConfirmStop] = useState<ConfirmStop | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dealFormOpen, setDealFormOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editDeal, setEditDeal] = useState<DealDto | null>(null);
  const [rerunDeal, setRerunDeal] = useState<DealDto | null>(null);
  const [createNotice, setCreateNotice] = useState<DealCreateResult | null>(null);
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
  const detailQuery = useQuery({
    queryKey: ["vendor", active.id, "deal", detailId],
    enabled: enabled && detailId !== null,
    queryFn: async ({ signal }) =>
      (await api.get<DealDto>(`vendor/deals/${detailId}`, { signal })).data,
  });
  const stopMutation = useMutation({
    mutationFn: async (body: StopRequest) =>
      (await api.post<{ stopped: number }>("vendor/deals/stop", { body })).data,
    onSuccess: async (result) => {
      setActionError(null);
      setCreateNotice(null);
      setDealFormOpen(false);
      setEditDeal(null);
      setRerunDeal(null);
      setConfirmStop(null);
      toast.success(
        `${result.stopped} ${result.stopped === 1 ? "meal stopped" : "meals stopped"}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deals"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deal"] }),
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
        Group meals into named deals. You can edit running deals, stop them, or run them again
        later.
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
          onCreated={async (result) => {
            setCreateNotice(result);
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
    setActionError(null);
  }

  async function stopConfirmed() {
    if (!confirmStop) return;
    const body: StopRequest =
      confirmStop.kind === "all"
        ? { all: true }
        : confirmStop.kind === "group"
          ? { groupId: confirmStop.id }
          : { dealIds: [confirmStop.id] };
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
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={stopMutation.isPending}
                    onClick={() => setConfirmStop({ kind: "all" })}
                  >
                    Stop all
                  </Button>
                ) : null}
              </div>
            </div>

            {actionError ? <FormAlert>{actionError}</FormAlert> : null}
            {createNotice ? (
              <div className="flex flex-col gap-2">
                {createNotice.created.length > 0 ? (
                  <FormAlert tone="success">
                    Deal started with {createNotice.created.length}{" "}
                    {createNotice.created.length === 1 ? "meal" : "meals"}.
                  </FormAlert>
                ) : null}
                {createNotice.skipped.length > 0 ? (
                  <FormAlert tone="info">
                    <p>Some meals were not added:</p>
                    <ul className="mt-1 list-disc pl-5">
                      {createNotice.skipped.map((item) => (
                        <li key={item.mealId}>
                          {item.mealName}: {item.message || item.reason}
                        </li>
                      ))}
                    </ul>
                  </FormAlert>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() => setCreateNotice(null)}
                >
                  Dismiss
                </Button>
              </div>
            ) : null}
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
                    <DealRow deal={deal} onOpen={() => setDetailId(deal.id)} />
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
      <Dialog
        open={detailId !== null}
        onOpenChange={(open) => {
          if (!open) setDetailId(null);
        }}
        title={detailQuery.data?.name ?? "Deal details"}
        description="Review this deal and its meals."
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto"
      >
        {detailQuery.isPending ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : detailQuery.isError ? (
          <ErrorState
            error={detailQuery.error}
            onRetry={() => void detailQuery.refetch()}
            retrying={detailQuery.isFetching}
          />
        ) : detailQuery.data ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {detailQuery.data.canEdit ? (
                <Button size="sm" onClick={() => setEditDeal(detailQuery.data!)}>
                  Edit deal
                </Button>
              ) : null}
              {detailQuery.data.canRerun ? (
                <Button
                  size="sm"
                  variant="primary"
                  className="shadow-sm"
                  onClick={() => setRerunDeal(detailQuery.data!)}
                >
                  <RotateCcw size={16} strokeWidth={2} aria-hidden />
                  Run again
                </Button>
              ) : null}
              {detailQuery.data.canEdit ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    setConfirmStop({
                      kind: "group",
                      id: detailQuery.data!.id,
                      name: detailQuery.data!.name,
                    })
                  }
                >
                  Stop deal
                </Button>
              ) : null}
            </div>
            <div className="grid gap-2 rounded-xl bg-navy-50/60 p-3 text-[13px] leading-5 sm:grid-cols-2">
              <p>
                <strong>Status:</strong> {STATE_STYLE[detailQuery.data.state].label}
              </p>
              <p>
                <strong>Dates:</strong> {formatDateTime(detailQuery.data.startsAt)} –{" "}
                {formatDateTime(detailQuery.data.endsAt)}
              </p>
              <p>
                <strong>Discount:</strong>{" "}
                {detailQuery.data.discount.percentOff !== null
                  ? `${detailQuery.data.discount.percentOff}% off`
                  : `Deal price ${formatGhs(detailQuery.data.discount.dealPriceGhs ?? "0")}`}
              </p>
              <p>
                <strong>Limit per meal:</strong> {detailQuery.data.maxPortionsPerMeal ?? "No limit"}
              </p>
            </div>
            <ul className="flex flex-col gap-2">
              {(detailQuery.data.meals ?? []).map((meal) => (
                <li
                  key={meal.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-navy">{meal.mealName}</p>
                    <p className="text-[12px] leading-4 text-ink-muted">
                      {formatGhs(meal.dealPriceGhs)} (regular {formatGhs(meal.regularPriceGhs)}) ·{" "}
                      {meal.portionsSold} sold
                      {meal.portionsLeft !== null ? ` · ${meal.portionsLeft} left` : ""}
                    </p>
                  </div>
                  {["LIVE", "SCHEDULED", "WAITING"].includes(meal.state) ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={stopMutation.isPending}
                      onClick={() =>
                        setConfirmStop({ kind: "meal", id: meal.id, name: meal.mealName })
                      }
                    >
                      Stop this meal
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Dialog>
      {editDeal ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditDeal(null);
          }}
          title={`Edit ${editDeal.name}`}
          className="max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-3xl overflow-y-auto"
          hideHeader
        >
          <DealEditForm
            deal={editDeal}
            meals={mealsQuery.data ?? []}
            minPercent={minPercent}
            maxPercent={maxPercent}
            maxDays={maxDays}
            onCancel={() => setEditDeal(null)}
            onSaved={async () => {
              setEditDeal(null);
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deals"] }),
                queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deal"] }),
                queryClient.invalidateQueries({ queryKey: marketKeys.all }),
              ]);
            }}
          />
        </Dialog>
      ) : null}
      {rerunDeal ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setRerunDeal(null);
          }}
          title={`Run ${rerunDeal.name} again`}
          className="max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto"
        >
          <DealRerunForm
            deal={rerunDeal}
            minPercent={minPercent}
            maxPercent={maxPercent}
            maxDays={maxDays}
            onCancel={() => setRerunDeal(null)}
            onCreated={async (result) => {
              setCreateNotice(result);
              setRerunDeal(null);
              setDetailId(null);
              setScope("current");
              setPage(1);
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["vendor", active.id, "deals"] }),
                queryClient.invalidateQueries({ queryKey: marketKeys.all }),
              ]);
            }}
          />
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={confirmStop !== null}
        onOpenChange={(open) => {
          if (!open && !stopMutation.isPending) setConfirmStop(null);
        }}
        title={
          confirmStop?.kind === "all"
            ? "Stop all current deals?"
            : confirmStop?.kind === "group"
              ? `Stop ${confirmStop.name}?`
              : confirmStop?.kind === "meal"
                ? `Stop ${confirmStop.name}?`
                : "Stop deal?"
        }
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
