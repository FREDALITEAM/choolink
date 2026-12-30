"use client";

import { Switch as RadixSwitch } from "radix-ui";
import { cn } from "@/lib/utils";

type Props = {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  /** Required when no visible label is associated. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
};

/** The 44px hit area is the wrapper; the visible track is 28px high. */
export function Switch({ className, ...props }: Props) {
  return (
    <RadixSwitch.Root
      className={cn(
        "group inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="relative h-7 w-12 rounded-full bg-ink-muted/50 transition-colors group-data-[state=checked]:bg-brand-navy dark:bg-white/20 dark:group-data-[state=checked]:bg-gold">
        <RadixSwitch.Thumb
          data-keep-white=""
          className="absolute top-0.5 left-0.5 block size-6 rounded-full bg-white shadow-card transition-transform duration-150 data-[state=checked]:translate-x-5"
        />
      </span>
    </RadixSwitch.Root>
  );
}
