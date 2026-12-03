"use client";

import { usePathname, useRouter } from "next/navigation";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Shown the moment a meal is tapped, while the meal itself loads: the sheet opens at once in the shape of the real one,
 * so the tap is answered immediately. It can be closed like the real sheet.
 */
export function MealSheetSkeleton() {
  const router = useRouter();
  const pathname = usePathname();
  if (!pathname.startsWith("/meals/")) return null;
  return (
    <Sheet open onOpenChange={(open) => !open && router.back()} title="Opening meal…">
      <div aria-busy="true" aria-live="polite" className="flex flex-col gap-5 pb-4">
        <span className="sr-only">Loading the meal</span>
        <Skeleton className="aspect-[16/10] w-full rounded-xl" />
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-7 w-20" />
        </div>
        <Skeleton className="h-20 w-full rounded-2xl" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-28 rounded-full" />
          <Skeleton className="h-8 w-32 rounded-full" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
        <div className="flex gap-2.5">
          <Skeleton className="h-11 w-32 rounded-lg" />
          <Skeleton className="h-13 flex-1 rounded-lg" />
        </div>
      </div>
    </Sheet>
  );
}
