import { respond } from "@/lib/http/response";
import { getDataSource } from "@/database/data-source";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { pesewasToGhs } from "@/lib/money/money";
import type { PublicContext } from "@/middleware/routes";

type When = Date;
interface VendorRow { slug: string; name: string; description: string | null; region: string; town: string; area: string; logo_key: string | null; cover_key: string | null; updated_at: When; menu_updated_at: When | null; meal_count: number }
interface MealRow { id: string; name: string; description: string | null; price_pesewas: number; updated_at: When; vendor_slug: string; vendor_name: string; town: string; area: string; category_slug: string | null; image_key: string | null }
interface CategoryRow { slug: string; name: string; description: string | null; updated_at: When; meal_count: number }
interface PlaceRow { region: string; town: string; area: string; vendor_count: number; updated_at: When }

/** Shared in-memory cache: the sitemap is read by crawlers and the web app's build, never per user. */
let cache: { at: number; data: unknown } | null = null;
const TTL_MS = 10 * 60 * 1000;
/** Google's limit is 50,000 URLs per sitemap file; the web app splits files, this keeps the response bounded. */
const MAX_MEALS = 45_000;

/**
 * Everything public a search engine may index, in one response for the web app's sitemap.xml and landing pages:
 * selling vendors (verified, payout active), their live meals, active categories, and the places that have food (region/town/area
 * with counts) so the app can build "food in Osu, Accra" pages only where there really is food. No personal data.
 */
export const SeoController = {
  async sitemap(ctx: PublicContext) {
    void ctx;
    if (cache && Date.now() - cache.at < TTL_MS) return respond.ok(cache.data);
    const db = await getDataSource();
    const selling = `v.status = 'VERIFIED' AND v.payout_status = 'ACTIVE'`;
    const [vendors, meals, categories, places] = await Promise.all([
      db.query(`SELECT v.slug, v.name, v.description, v.region, v.town, v.area, v.logo_key, v.cover_key, v.updated_at,
                       (SELECT max(m.updated_at) FROM meals m WHERE m.vendor_id = v.id AND NOT m.is_archived) AS menu_updated_at,
                       (SELECT count(*)::int FROM meals m WHERE m.vendor_id = v.id AND NOT m.is_archived) AS meal_count
                  FROM vendors v WHERE ${selling} ORDER BY v.updated_at DESC`),
      db.query(`SELECT m.id, m.name, m.description, m.price_pesewas, m.updated_at, v.slug AS vendor_slug, v.name AS vendor_name, v.town, v.area, c.slug AS category_slug,
                       (SELECT card_key FROM meal_images i WHERE i.meal_id = m.id ORDER BY sort_order, created_at LIMIT 1) AS image_key
                  FROM meals m JOIN vendors v ON v.id = m.vendor_id LEFT JOIN categories c ON c.id = m.category_id
                 WHERE ${selling} AND NOT m.is_archived ORDER BY m.updated_at DESC LIMIT ${MAX_MEALS}`),
      db.query(`SELECT c.slug, c.name, c.description, c.updated_at,
                       (SELECT count(*)::int FROM meals m JOIN vendors v ON v.id = m.vendor_id WHERE m.category_id = c.id AND NOT m.is_archived AND ${selling}) AS meal_count
                  FROM categories c WHERE c.is_active ORDER BY c.sort_order, c.name`),
      db.query(`SELECT v.region, v.town, v.area, count(*)::int AS vendor_count, max(v.updated_at) AS updated_at
                  FROM vendors v WHERE ${selling} GROUP BY v.region, v.town, v.area ORDER BY v.region, v.town, v.area`),
    ]) as [VendorRow[], MealRow[], CategoryRow[], PlaceRow[]];
    const data = {
      generatedAt: new Date(),
      vendors: vendors.map((v) => ({ slug: v.slug, name: v.name, description: v.description, region: v.region, town: v.town, area: v.area,
        logoUrl: resolveImageUrl(v.logo_key), coverUrl: resolveImageUrl(v.cover_key), mealCount: v.meal_count,
        updatedAt: v.menu_updated_at && v.menu_updated_at > v.updated_at ? v.menu_updated_at : v.updated_at })),
      meals: meals.map((m) => ({ id: m.id, name: m.name, description: m.description, priceGhs: pesewasToGhs(m.price_pesewas), vendorSlug: m.vendor_slug, vendorName: m.vendor_name,
        town: m.town, area: m.area, categorySlug: m.category_slug, imageUrl: resolveImageUrl(m.image_key), updatedAt: m.updated_at })),
      categories: categories.map((c) => ({ slug: c.slug, name: c.name, description: c.description, mealCount: c.meal_count, updatedAt: c.updated_at })),
      places: places.map((p) => ({ region: p.region, town: p.town, area: p.area, vendorCount: p.vendor_count, updatedAt: p.updated_at })),
    };
    cache = { at: Date.now(), data };
    return respond.ok(data);
  },
};
