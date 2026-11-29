import type { Metadata } from "next";
import { Suspense } from "react";
import { MealDetail } from "@/features/marketplace/MealDetail";
import { loadMeal } from "@/features/marketplace/meal";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatGhs } from "@/lib/format/money";
import { MealSchema } from "@/features/seo/public";
import { SITE_URL, seoPaths } from "@/lib/seo/site";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const meal = await loadMeal((await params).id);
  const image = meal.images[0]?.url ?? meal.images[0]?.cardUrl;
  const description =
    `${meal.name} from ${meal.vendor.name}, ${formatGhs(meal.priceGhs)}. ${meal.description ?? ""}`.trim();
  return {
    title: `${meal.name} – ${formatGhs(meal.priceGhs)} from ${meal.vendor.name}, ${meal.vendor.location.area}`,
    description,
    alternates: { canonical: `${SITE_URL()}${seoPaths.meal(meal.id)}` },
    openGraph: {
      title: meal.name,
      description,
      type: "website",
      ...(image ? { images: [{ url: image }] } : {}),
    },
  };
}

async function Content({ params }: Props) {
  const meal = await loadMeal((await params).id);
  return (
    <>
      <MealSchema meal={meal} area={meal.vendor.location.area} vendorName={meal.vendor.name} />
      <div className="mx-auto w-full max-w-xl">
        <MealDetail meal={meal} priorityImage />
      </div>
    </>
  );
}

export default function MealPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-xl flex-col gap-4" aria-busy="true">
          <Skeleton className="aspect-[4/3] rounded-xl" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}
