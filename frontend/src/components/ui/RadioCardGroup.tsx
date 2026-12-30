"use client";

import type { ReactNode } from "react";
import { RadioGroup } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type RadioCardOption = {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
};

type Props = {
  options: readonly RadioCardOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  /** Accessible name for the group, for example "Pickup or delivery". */
  label: string;
  name?: string;
  columns?: 1 | 2;
  className?: string;
};

/** Choice cards such as Pickup / Delivery or the payment mode. Selected = navy border, navy-50 fill and a check. */
export function RadioCardGroup({
  options,
  value,
  onValueChange,
  label,
  name,
  columns = 1,
  className,
}: Props) {
  return (
    <RadioGroup.Root
      value={value}
      onValueChange={onValueChange}
      name={name}
      aria-label={label}
      className={cn("grid gap-3", columns === 2 && "sm:grid-cols-2", className)}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className="group relative flex min-h-16 items-start gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:border-navy/50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-navy data-[state=checked]:bg-navy-50"
        >
          {option.icon ? <span className="mt-0.5 shrink-0 text-navy">{option.icon}</span> : null}
          <span className="flex flex-1 flex-col">
            <span className="text-[15px] leading-5 font-semibold text-navy">{option.label}</span>
            {option.description ? (
              <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
                {option.description}
              </span>
            ) : null}
          </span>
          <span
            aria-hidden
            className="flex size-6 shrink-0 items-center justify-center rounded-full border border-ink-muted bg-surface text-white group-data-[state=checked]:border-brand-navy group-data-[state=checked]:bg-brand-navy dark:text-brand-navy-deep dark:group-data-[state=checked]:border-gold dark:group-data-[state=checked]:bg-gold"
          >
            <RadioGroup.Indicator>
              <Check size={14} strokeWidth={3} />
            </RadioGroup.Indicator>
          </span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
