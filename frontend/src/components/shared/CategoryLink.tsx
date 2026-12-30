import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A category chip that navigates. Same look as CategoryChip. */
export function CategoryLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "inline-flex h-11 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-[15px] leading-5 font-semibold whitespace-nowrap text-navy transition-colors hover:border-navy/40 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}
