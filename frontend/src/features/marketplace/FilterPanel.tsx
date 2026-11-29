"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import type { MealSort } from "@/lib/api/types/marketplace";
import { toMoneyString } from "@/lib/format/money";
import type { MealFilters } from "./filters";
import { useCategories } from "./hooks";

type Props = {
  value: MealFilters;
  onChange: (next: MealFilters) => void;
  /** Hide the category field on a category page. */
  hideCategory?: boolean;
};

export const SORT_OPTIONS: { value: MealSort; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "popular", label: "Popular" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

const ALL = "all";

function TextCommit({
  label,
  initial,
  onCommit,
  money,
  placeholder,
}: {
  label: string;
  initial: string;
  onCommit: (value: string) => void;
  money?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | undefined>();

  function commit() {
    const value = text.trim();
    if (money && value && !toMoneyString(value)) {
      setError("Enter an amount such as 25 or 25.50");
      return;
    }
    setError(undefined);
    if (value !== initial) onCommit(value);
  }

  return (
    <FormField label={label} error={error}>
      {(control) => {
        const props = {
          ...control,
          value: text,
          placeholder,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value),
          onBlur: commit,
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          },
        };
        return money ? <MoneyInput {...props} /> : <Input {...props} autoComplete="off" />;
      }}
    </FormField>
  );
}

/** The filter fields, used in the mobile sheet and the desktop sidebar. Text and price fields apply on blur or Enter. */
export function FilterPanel({ value, onChange, hideCategory }: Props) {
  const categories = useCategories();
  const set = (patch: Partial<MealFilters>) => onChange({ ...value, ...patch });

  return (
    <div className="flex flex-col gap-4">
      <FormField label="Sort by">
        {(control) => (
          <Select
            {...control}
            value={value.sort}
            onValueChange={(sort) => set({ sort: sort as MealSort })}
            options={SORT_OPTIONS}
          />
        )}
      </FormField>

      {hideCategory ? null : (
        <FormField label="Category">
          {(control) => (
            <Select
              {...control}
              value={value.categoryId || ALL}
              onValueChange={(id) => set({ categoryId: id === ALL ? "" : id })}
              placeholder={categories.isPending ? "Loading…" : "All categories"}
              options={[
                { value: ALL, label: "All categories" },
                ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}
        </FormField>
      )}

      <TextCommit
        key={`town-${value.town}`}
        label="Town"
        initial={value.town}
        placeholder="For example Accra"
        onCommit={(town) => set({ town })}
      />

      <div className="grid grid-cols-2 gap-3">
        <TextCommit
          key={`min-${value.minPriceGhs}`}
          label="Lowest price"
          money
          initial={value.minPriceGhs}
          onCommit={(minPriceGhs) => set({ minPriceGhs })}
        />
        <TextCommit
          key={`max-${value.maxPriceGhs}`}
          label="Highest price"
          money
          initial={value.maxPriceGhs}
          onCommit={(maxPriceGhs) => set({ maxPriceGhs })}
        />
      </div>

      <fieldset className="flex flex-col">
        <legend className="mb-1 text-[13px] leading-[18px] font-semibold text-ink">
          Show only
        </legend>
        <Checkbox
          checked={value.availableOnly}
          onCheckedChange={(availableOnly) => set({ availableOnly })}
        >
          Available to order now
        </Checkbox>
        <Checkbox checked={value.pickup} onCheckedChange={(pickup) => set({ pickup })}>
          Offers pickup
        </Checkbox>
        <Checkbox checked={value.delivery} onCheckedChange={(delivery) => set({ delivery })}>
          Offers delivery
        </Checkbox>
      </fieldset>
    </div>
  );
}
