import { Suspense } from "react";
import { connection } from "next/server";
import { loadMeal } from "@/features/marketplace/meal";
import { MealSheet } from "@/features/marketplace/MealSheet";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <MealSheet meal={await loadMeal(id)} />;
}

export default function MealModal({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}
