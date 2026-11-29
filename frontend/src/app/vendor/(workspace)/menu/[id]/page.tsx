import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { MealEditor } from "@/features/vendor/menu/MealEditor";

export const metadata = { title: "Edit meal" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MealEditor id={id} />;
}

export default function EditMealPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-64 w-full max-w-2xl rounded-xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
