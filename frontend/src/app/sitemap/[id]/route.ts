import { getSeoIndex, SITE_URL, slugify, seoPaths, STATIC_SEO_PATHS } from "@/lib/seo/site";

const CHUNK_SIZE = 10_000;

function xmlEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function urlEntry(url: string, lastModified?: string, images: string[] = [], priority?: number) {
  const last = lastModified && !Number.isNaN(new Date(lastModified).getTime()) ? `\n    <lastmod>${new Date(lastModified).toISOString()}</lastmod>` : "";
  const imageXml = images.filter(Boolean).map((image) => `\n    <image:image><image:loc>${xmlEscape(image)}</image:loc></image:image>`).join("");
  const priorityXml = priority ? `\n    <priority>${priority}</priority>` : "";
  return `  <url><loc>${xmlEscape(url)}</loc>${last}${imageXml}${priorityXml}\n  </url>`;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const id = (await context.params).id.replace(/\.xml$/, "");
  const base = SITE_URL();
  let entries: string[];
  let index;
  try {
    index = await getSeoIndex();
  } catch {
    index = null;
  }

  if (id === "static") {
    entries = STATIC_SEO_PATHS.map((path) => urlEntry(`${base}${path}`, undefined, [], path === "/" ? 1 : path === "/vendor-refund-policy" ? 0.3 : 0.9));
  } else if (index && id === "categories") {
    entries = index.categories.filter((category) => category.mealCount > 0).map((category) => urlEntry(`${base}${seoPaths.category(category.slug)}`, category.updatedAt, [], 0.8));
    const pairs = new Map<string, { category: string; town: string; count: number; dates: string[] }>();
    for (const meal of index.meals) {
      if (!meal.categorySlug) continue;
      const key = `${slugify(meal.categorySlug)}:${slugify(meal.town)}`;
      const pair = pairs.get(key) ?? { category: meal.categorySlug, town: meal.town, count: 0, dates: [] };
      pair.count += 1;
      pair.dates.push(meal.updatedAt);
      pairs.set(key, pair);
    }
    for (const pair of pairs.values()) {
      if (pair.count < 2) continue;
      entries.push(urlEntry(`${base}${seoPaths.categoryTown(pair.category, pair.town)}`, pair.dates.sort().at(-1), [], 0.8));
    }
  } else if (index && id === "places") {
    entries = [];
    const towns = new Map<string, { town: string; count: number; date: string }>();
    for (const place of index.places) {
      if (place.vendorCount <= 0) continue;
      const key = slugify(place.town);
      towns.set(key, { town: place.town, count: (towns.get(key)?.count ?? 0) + place.vendorCount, date: place.updatedAt });
    }
    for (const place of towns.values()) entries.push(urlEntry(`${base}${seoPaths.town(place.town)}`, place.date, [], 0.8));
    const areas = new Map<string, { town: string; area: string; date: string }>();
    for (const place of index.places) {
      if (place.vendorCount > 0 && place.area) areas.set(`${slugify(place.town)}:${slugify(place.area)}`, { town: place.town, area: place.area, date: place.updatedAt });
    }
    for (const place of areas.values()) entries.push(urlEntry(`${base}${seoPaths.area(place.town, place.area)}`, place.date, [], 0.8));
  } else if (index && id === "vendors") {
    entries = index.vendors.filter((vendor) => vendor.mealCount > 0).map((vendor) => urlEntry(`${base}${seoPaths.vendor(vendor.slug)}`, vendor.updatedAt, [vendor.logoUrl, vendor.coverUrl].filter((value): value is string => Boolean(value)), 0.7));
  } else if (index) {
    const match = /^meals-(\d+)$/.exec(id);
    if (!match) entries = [];
    else {
      const chunk = Number(match[1]);
      entries = Number.isSafeInteger(chunk) && chunk >= 0
        ? index.meals.slice(chunk * CHUNK_SIZE, (chunk + 1) * CHUNK_SIZE).map((meal) => urlEntry(`${base}${seoPaths.meal(meal.id)}`, meal.updatedAt, meal.imageUrl ? [meal.imageUrl] : [], 0.6))
        : [];
    }
  } else {
    entries = [];
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entries.join("\n")}\n</urlset>`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" } });
}
