"use client";

import { usePathname, useRouter } from "next/navigation";
import { Sheet } from "@/components/ui/Sheet";
import type { MealDetailDto } from "@/lib/api/types/marketplace";
import { MealDetail } from "./MealDetail";

/** The meal opened from a card: a sheet over the page the person was on. Reloading shows the full page instead. */
export function MealSheet({
  meal,
  returnHomeOnClose = false,
}: {
  meal: MealDetailDto;
  returnHomeOnClose?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // The slot keeps its last page after a soft navigation, so the sheet removes itself once the URL has left the meal.
  if (!pathname.startsWith("/meals/")) return null;
  const close = () => {
    if (returnHomeOnClose) {
      router.replace("/");
      return;
    }
    router.back();
  };
  return (
    <Sheet open onOpenChange={(open) => !open && close()} title={meal.name}>
      <MealDetail meal={meal} showName={false} onAdded={close} />
    </Sheet>
  );
}
