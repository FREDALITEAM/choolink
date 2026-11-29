"use client";

import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import type { AnalyticsPeriod } from "@/lib/api/types/vendor";
import { cn } from "@/lib/utils";

export type PeriodState = { period: AnalyticsPeriod; from: string; to: string };
export const DEFAULT_PERIOD: PeriodState = { period: "today", from: "", to: "" };

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last30", label: "Last 30 days" },
  { value: "custom", label: "Custom" },
];

const dayIso = (date: string, addDays = 0) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
};

/** The query the analytics and report endpoints take (rangeFrom() in analytics.service.ts), or null while a custom range is incomplete. */
export function periodQuery(
  state: PeriodState,
): { period: string; from?: string; to?: string } | null {
  if (state.period !== "custom") return { period: state.period };
  if (!state.from || !state.to || state.to < state.from) return null;
  return { period: "custom", from: dayIso(state.from), to: dayIso(state.to, 1) };
}

export function PeriodPicker({
  value,
  onChange,
}: {
  value: PeriodState;
  onChange: (value: PeriodState) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={value.period === p.value}
            onClick={() => onChange({ ...value, period: p.value })}
            className={cn(
              "h-11 rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
              value.period === p.value
                ? "border-navy bg-navy text-white"
                : "border-line bg-white text-navy hover:bg-navy-50",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {value.period === "custom" ? (
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="From">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={value.from}
                onChange={(e) => onChange({ ...value, from: e.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="To"
            error={
              value.from && value.to && value.to < value.from
                ? "Choose a day on or after the start."
                : undefined
            }
          >
            {(c) => (
              <Input
                {...c}
                type="date"
                value={value.to}
                onChange={(e) => onChange({ ...value, to: e.target.value })}
              />
            )}
          </FormField>
        </div>
      ) : null}
    </div>
  );
}
