"use client";

import { useLinkStatus } from "next/link";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/utils";

/**
 * Put inside a <Link>: while that link's page is still loading, a soft veil with "Opening…" covers the nearest
 * positioned ancestor (the card), so the tap is visibly answered. Always rendered and only faded, so nothing shifts.
 */
export function LinkPendingVeil({
  label = "Opening…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-surface/65 backdrop-blur-[1px] transition-opacity duration-150",
        pending ? "opacity-100 delay-75" : "opacity-0",
        className,
      )}
    >
      <span className="inline-flex items-center gap-2 rounded-full bg-brand-navy px-3 py-1.5 text-[12px] font-bold text-white shadow-raised">
        <Spinner className="size-3.5" />
        {label}
      </span>
    </span>
  );
}
