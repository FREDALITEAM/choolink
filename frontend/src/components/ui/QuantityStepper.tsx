"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  /** From the API's `maxQuantity`. */
  max?: number;
  disabled?: boolean;
  /** What is being counted, for screen readers: "Jollof rice". */
  label: string;
  className?: string;
};

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 99,
  disabled,
  label,
  className,
}: Props) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-lg border border-line bg-surface text-navy transition-colors hover:bg-navy-50 active:scale-95 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      role="group"
      aria-label={`Quantity of ${label}`}
      className={cn("inline-flex items-center gap-1", className)}
    >
      <button
        type="button"
        className={button}
        aria-label={`Decrease quantity of ${label}`}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus size={20} strokeWidth={1.75} aria-hidden />
      </button>
      <output
        aria-live="polite"
        className="min-w-10 text-center text-[17px] font-bold text-navy tabular-nums"
      >
        {value}
      </output>
      <button
        type="button"
        className={button}
        aria-label={`Increase quantity of ${label}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus size={20} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
