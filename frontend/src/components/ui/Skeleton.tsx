import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** A navy-50 block with a gentle pulse. Build skeletons that mirror the real layout. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn("animate-shimmer rounded-lg bg-navy-50", className)}
      {...props}
    />
  );
}
