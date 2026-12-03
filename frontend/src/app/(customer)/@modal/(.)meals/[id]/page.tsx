import { Suspense } from "react";
import { connection } from "next/server";
import { loadMeal } from "@/features/marketplace/meal";
import { MealSheet } from "@/features/marketplace/MealSheet";
import { MealSheetSkeleton } from "@/features/marketplace/MealSheetSkeleton";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <MealSheet meal={await loadMeal(id)} />;
}

export default function MealModal({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<MealSheetSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
