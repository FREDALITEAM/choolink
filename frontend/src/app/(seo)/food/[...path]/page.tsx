import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategorySeoPage } from "@/features/seo/public";
import { getSeoIndex, seoPaths, SITE_URL, slugify } from "@/lib/seo/site";

type Props = { params: Promise<{ path: string[] }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { path } = await params;
  if (!path?.length || (path.length !== 1 && path.length !== 3) || (path.length === 3 && path[1] !== "in"))
    return { title: "Not found", robots: { index: false, follow: true } };
  const index = await getSeoIndex().catch(() => null);
  const category = index?.categories.find((item) => slugify(item.slug) === slugify(path[0]));
  const town = path.length === 3 ? index?.places.find((item) => slugify(item.town) === slugify(path[2]))?.town : undefined;
  const count = index?.meals.filter((meal) =>
    slugify(meal.categorySlug ?? "") === slugify(path[0]) &&
    (!town || slugify(meal.town) === slugify(town)),
  ).length ?? 0;
  if (!category) return { title: "Food not found", robots: { index: false, follow: true } };
  const canonical = `${SITE_URL()}${town ? seoPaths.categoryTown(category.slug, town) : seoPaths.category(category.slug)}`;
  return {
    title: town ? `${category.name} in ${town}` : `${category.name} meals in Ghana`,
    description: category.description ?? `Browse live ${category.name} meals from ChooLink vendors${town ? ` in ${town}` : ""}.`,
    alternates: { canonical },
    ...(!count || (town && count < 2) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function FoodCategoryPage({ params }: Props) {
  const { path } = await params;
  if (!path?.length || (path.length !== 1 && path.length !== 3) || (path.length === 3 && path[1] !== "in"))
    notFound();
  return <CategorySeoPage slug={path[0]} town={path.length === 3 ? path[2] : undefined} />;
}
