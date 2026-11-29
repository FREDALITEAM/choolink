import "server-only";
import { cacheLife } from "next/cache";
import { env } from "@/lib/env";

export type SeoVendor = {
  slug: string;
  name: string;
  description: string | null;
  region: string;
  town: string;
  area: string;
  logoUrl: string | null;
  coverUrl: string | null;
  mealCount: number;
  updatedAt: string;
};

export type SeoMeal = {
  id: string;
  name: string;
  description: string | null;
  priceGhs: string;
  vendorSlug: string;
  vendorName: string;
  town: string;
  area: string;
  categorySlug: string | null;
  imageUrl: string | null;
  updatedAt: string;
};

export type SeoCategory = {
  slug: string;
  name: string;
  description: string | null;
  mealCount: number;
  updatedAt: string;
};

export type SeoPlace = {
  region: string;
  town: string;
  area: string;
  vendorCount: number;
  updatedAt: string;
};

export type SeoIndex = {
  generatedAt: string;
  vendors: SeoVendor[];
  meals: SeoMeal[];
  categories: SeoCategory[];
  places: SeoPlace[];
};

export const SITE_URL = () =>
  (process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3001").replace(/\/+$/, "");

export function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const seoPaths = {
  category: (slug: string) => `/food/${slugify(slug)}`,
  town: (town: string) => `/food-in/${slugify(town)}`,
  area: (town: string, area: string) => `/food-in/${slugify(town)}/${slugify(area)}`,
  categoryTown: (category: string, town: string) =>
    `/food/${slugify(category)}/in/${slugify(town)}`,
  vendor: (slug: string) => `/vendors/${slugify(slug)}`,
  meal: (id: string) => `/meals/${id}`,
};

export const STATIC_SEO_PATHS = [
  "/",
  "/order-food-online",
  "/food-delivery",
  "/pickup",
  "/pay-for-me",
  "/ask-the-community",
  "/food-near-me",
  "/cheap-food",
  "/food-open-now",
  "/about",
  "/sell-on-choolink",
  "/vendor-refund-policy",
];

export async function getSeoIndex(): Promise<SeoIndex> {
  "use cache";
  cacheLife({ stale: 600, revalidate: 600, expire: 3600 });
  const response = await fetch(`${env().API_URL}/api/v1/seo/sitemap`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`seo/sitemap answered ${response.status}`);
  const envelope = (await response.json()) as { data?: SeoIndex };
  if (!envelope.data) throw new Error("seo/sitemap returned no data");
  return envelope.data;
}

export function indexOf(items: string[]) {
  return [...items];
}
