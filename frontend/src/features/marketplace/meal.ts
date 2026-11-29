import { notFound } from "next/navigation";
import type { MealDetailDto } from "@/lib/api/types/marketplace";
import { publicGet } from "@/lib/marketplace/server";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The meal for a page, or the 404 page. */
export async function loadMeal(id: string): Promise<MealDetailDto> {
  if (!UUID.test(id)) notFound();
  const meal = await publicGet<MealDetailDto>(`marketplace/meals/${id}`);
  if (!meal) notFound();
  return meal;
}
