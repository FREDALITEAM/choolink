"use client";

import type { ReactNode } from "react";
import { Checkbox as RadixCheckbox } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  checked?: boolean | "indeterminate";
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  /** The text beside the box. The whole row is clickable. */
  children: ReactNode;
  description?: string;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function Checkbox({
  checked,
  onCheckedChange,
  disabled,
  id,
  name,
  children,
  description,
  className,
  ...aria
}: Props) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-3 py-2",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <RadixCheckbox.Root
        id={id}
        name={name}
        checked={checked}
        onCheckedChange={(next) => onCheckedChange?.(next === true)}
        disabled={disabled}
        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-ink-muted bg-surface transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none aria-[invalid=true]:border-danger data-[state=checked]:border-brand-navy data-[state=checked]:bg-brand-navy dark:data-[state=checked]:border-gold dark:data-[state=checked]:bg-gold"
        {...aria}
      >
        <RadixCheckbox.Indicator className="text-white dark:text-brand-navy-deep">
          <Check size={16} strokeWidth={2.5} aria-hidden />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <span className="flex flex-col">
        <span className="text-[15px] leading-[22px] text-ink">{children}</span>
        {description ? (
          <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}
