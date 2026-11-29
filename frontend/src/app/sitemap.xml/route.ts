import { getSeoIndex, SITE_URL } from "@/lib/seo/site";

export async function GET() {
  const base = SITE_URL();
  let index;
  try {
    index = await getSeoIndex();
  } catch {
    index = null;
  }
  const chunks = Math.max(1, Math.ceil((index?.meals.length ?? 0) / 10_000));
  const ids = ["static", "categories", "places", "vendors"];
  for (let i = 0; i < chunks; i += 1) ids.push(`meals-${i}`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${ids.map((id) => `  <sitemap><loc>${base}/sitemap/${id}.xml</loc></sitemap>`).join("\n")}\n</sitemapindex>`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" },
  });
}
