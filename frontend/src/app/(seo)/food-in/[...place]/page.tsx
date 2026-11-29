import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlaceSeoPage } from "@/features/seo/public";
import { getSeoIndex, seoPaths, SITE_URL, slugify } from "@/lib/seo/site";

type Props = { params: Promise<{ place: string[] }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { place } = await params;
  if (!place?.length || place.length > 2) return { title: "Place not found", robots: { index: false, follow: true } };
  const index = await getSeoIndex().catch(() => null);
  const found = index?.places.find((item) =>
    slugify(item.town) === slugify(place[0]) &&
    (!place[1] || slugify(item.area) === slugify(place[1])) &&
    item.vendorCount > 0,
  );
  if (!found) return { title: "Place not found", robots: { index: false, follow: true } };
  const path = place[1] ? seoPaths.area(found.town, found.area) : seoPaths.town(found.town);
  return {
    title: place[1] ? `Food in ${found.area}, ${found.town}` : `Food in ${found.town}`,
    description: `Browse live food menus from ChooLink vendors in ${found.area}, ${found.town}.`,
    alternates: { canonical: `${SITE_URL()}${path}` },
  };
}

export default async function FoodInPage({ params }: Props) {
  const { place } = await params;
  if (!place?.length || place.length > 2) notFound();
  return <PlaceSeoPage town={place[0]} area={place[1]} />;
}
