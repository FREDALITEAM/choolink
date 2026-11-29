import type { Metadata } from "next";
import type { Route } from "next";
import { notFound } from "next/navigation";
import type { CategoryDto } from "@/lib/api/types/marketplace";
import { publicGet } from "@/lib/marketplace/server";
import { permanentRedirect } from "next/navigation";
import { seoPaths } from "@/lib/seo/site";

type Props = { params: Promise<{ slug: string }> };

async function loadCategory(slug: string): Promise<CategoryDto> {
  const categories = await publicGet<CategoryDto[]>("marketplace/categories");
  const category = categories?.find((c) => c.slug === slug);
  if (!category) notFound();
  return category;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = await loadCategory((await params).slug);
  return {
    title: category.name,
    description: `${category.name} meals from ChooLink vendors.`,
    alternates: { canonical: seoPaths.category(category.slug) },
  };
}

async function Content({ params }: Props) {
  const category = await loadCategory((await params).slug);
  permanentRedirect(seoPaths.category(category.slug) as Route);
  return null;
}

export default function CategoryPage({ params }: Props) {
  return <Content params={params} />;
}
