import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean };

/** One option in a horizontal row of categories. Selected = navy fill with white text. */
export function CategoryChip({ selected, className, type = "button", ...props }: Props) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-[15px] leading-5 font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none",
        selected
          ? "border-brand-navy bg-brand-navy text-white"
          : "border-line bg-surface text-navy hover:border-navy/40 hover:bg-navy-50",
        className,
      )}
      {...props}
    />
  );
}
