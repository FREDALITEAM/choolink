import { Suspense } from "react";
import { connection } from "next/server";
import { loadMeal } from "@/features/marketplace/meal";
import { MealSheet } from "@/features/marketplace/MealSheet";
import { MealSheetSkeleton } from "@/features/marketplace/MealSheetSkeleton";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function Content({ params, searchParams }: Props) {
  await connection();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <MealSheet meal={await loadMeal(id)} returnHomeOnClose={query.fromShare === "1"} />;
}

export default function MealModal(props: Props) {
  return (
    <Suspense fallback={<MealSheetSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}
