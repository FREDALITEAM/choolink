import { getDataSource } from "@/database/data-source";
import { Errors } from "@/lib/errors/errors";
import { buildPaginationMeta } from "@/lib/http/pagination";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { checkRateLimit } from "@/lib/rateLimit/inMemoryRateLimiter";
import { SQL_CAN_ORDER } from "@/utils/helpers/storeHours";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { loadMealParts, mealDto, type MealRow } from "@/modules/menu/menu.service";
import { DEAL_COLS, DEAL_JOIN, EFFECTIVE_PRICE, dealFields, type DealCols } from "@/modules/deal/dealDto";
import { ratingDto, refreshRatingPolicy } from "@/modules/review/rating";
import { loadHours, loadVendor, publicVendorDto, zoneDto, type ZoneRow } from "@/modules/vendor/vendor.service";

/**
 * The marketplace shows meals from every SELLING vendor together. A vendor sells when it is VERIFIED and its payout account is ACTIVE
 * (otherwise customers could not pay it). Closed stores stay visible but cannot be ordered from: each card says so.
 *
 * Honesty rules (from the brief): "Trending" and "Popular" are computed only from real paid orders; until there is enough data the app
 * shows "Picked by ChooLink" (curated) instead, and paid placement is always labelled "Sponsored". No numbers are invented.
 */
const SELLING = `v.status = 'VERIFIED' AND v.payout_status = 'ACTIVE'`;
const CARD_COLS = `m.id, m.name, m.price_pesewas, m.is_available, m.category_id, c.name AS category_name, m.created_at,
  v.id AS vendor_id, v.name AS vendor_name, v.slug AS vendor_slug, v.logo_key AS vendor_logo, v.town AS vendor_town, v.area AS vendor_area,
  v.pickup_enabled, v.delivery_enabled, v.rating_count, v.rating_sum, ${SQL_CAN_ORDER} AS can_order,
  (SELECT card_key FROM meal_images i WHERE i.meal_id = m.id ORDER BY sort_order, created_at LIMIT 1) AS card_key, ${DEAL_COLS},
  EXISTS (SELECT 1 FROM meal_extras e WHERE e.meal_id = m.id AND NOT e.is_archived AND e.is_available
            AND EXISTS (SELECT 1 FROM meal_extra_options o WHERE o.extra_id = e.id AND NOT o.is_archived AND o.is_available)) AS has_extras`;
const CARD_FROM = `meals m JOIN vendors v ON v.id = m.vendor_id LEFT JOIN categories c ON c.id = m.category_id ${DEAL_JOIN}`;

interface CardRow extends DealCols {
  id: string; name: string; price_pesewas: number; is_available: boolean; category_id: string | null; category_name: string | null; created_at: Date;
  vendor_id: string; vendor_name: string; vendor_slug: string; vendor_logo: string | null; vendor_town: string; vendor_area: string;
  pickup_enabled: boolean; delivery_enabled: boolean; can_order: boolean; card_key: string | null; has_extras: boolean; label?: string | null; rating_count?: number; rating_sum?: number;
}
export type CardLabel = "TRENDING" | "POPULAR" | "PICKED_BY_CHOOLINK" | "SPONSORED" | "NEW";

export function cardDto(r: CardRow, label: CardLabel | null = null) {
  return {
    id: r.id, name: r.name, ...dealFields(r, r.price_pesewas), imageUrl: resolveImageUrl(r.card_key),
    categoryId: r.category_id, categoryName: r.category_name, hasExtras: r.has_extras,
    available: r.is_available && r.can_order, soldOut: !r.is_available, storeOpen: r.can_order,
    pickupEnabled: r.pickup_enabled, deliveryEnabled: r.delivery_enabled,
    vendor: { id: r.vendor_id, name: r.vendor_name, slug: r.vendor_slug, logoUrl: resolveImageUrl(r.vendor_logo), town: r.vendor_town, area: r.vendor_area, rating: ratingDto(r.rating_count, r.rating_sum) },
    label: (r.label as CardLabel | undefined) ?? label,
  };
}

export interface MealSearch {
  page: number; limit: number; skip: number; q?: string; categoryId?: string; vendorId?: string; town?: string;
  minPesewas?: number; maxPesewas?: number; availableOnly?: boolean; pickup?: boolean; delivery?: boolean;
  sort?: "recommended" | "popular" | "newest" | "price_asc" | "price_desc";
  /** Who is looking (user id or IP) and an optional client-chosen seed: they only decide which fair order this visitor sees. */
  visitor?: string; seed?: string;
}

/**
 * Fair mix. One order for a visitor for `rotation_hours`, then it changes: the seed is (client seed or visitor) + the current time bucket.
 * Built in rounds: round 1 is the best orderable meal of EVERY vendor, round 2 the second best of every vendor, and so on, so no vendor
 * can fill a page. Inside a round the vendors are shuffled by the seed, and a newly verified vendor is pulled earlier (fading over N days).
 * Meals that cannot be ordered now (closed store, sold out) come after all that can. Deterministic for a given seed (md5), so paging is stable.
 */
function fairMixSql(seedParam: string, newDaysParam: string, liftParam: string, minParam: string, onParam: string) {
  const f = (expr: string) => `(('x' || substr(md5(${expr}), 1, 8))::bit(32)::bigint / 4294967295.0)`;
  return {
    cols: `, (m.is_available AND ${SQL_CAN_ORDER}) AS fm_ok, ${POPULARITY} AS fm_pop,
       ${f(`m.id::text || ${seedParam}`)} AS fm_meal, v.verified_at AS fm_verified, v.rating_count AS fm_rc, v.rating_sum AS fm_rs`,
    wrap: (inner: string) => `SELECT x.*, row_number() OVER (PARTITION BY x.vendor_id, x.fm_ok ORDER BY x.fm_pop DESC, x.fm_meal, x.id) AS fm_rn FROM (${inner}) x`,
    order: `fm_ok DESC, fm_rn,
       (${f(`vendor_id::text || ${seedParam}`)} - CASE WHEN ${newDaysParam}::int > 0 AND fm_verified IS NOT NULL
          THEN 0.35 * GREATEST(0, 1 - EXTRACT(EPOCH FROM (now() - fm_verified)) / 86400.0 / ${newDaysParam}::int) ELSE 0 END)
          - CASE WHEN ${onParam}::int = 1 AND ${liftParam}::int > 0 AND fm_rc > 0 AND fm_rc >= ${minParam}::int
              THEN (${liftParam}::int / 100.0) * 0.5 * GREATEST(-1, LEAST(1, ((fm_rs::numeric / fm_rc) - 3.0) / 2.0)) ELSE 0 END,
       vendor_id, id`,
  };
}

const POPULARITY = `COALESCE((SELECT sum(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
   WHERE oi.meal_id = m.id AND o.paid_at > now() - interval '30 days' AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED')), 0)`;

export const MarketplaceService = {
  async home() {
    await refreshRatingPolicy();
    const db = await getDataSource();
    const minOrders = await PlatformSettingService.value("marketplace.trending_min_orders");
    const recentPaid = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM orders WHERE paid_at > now() - interval '48 hours'`))[0].n;

    // Trending: real orders in the last 48 hours, with recent meal-page views as a light tie-breaker.
    let trending: ReturnType<typeof cardDto>[] = [];
    let trendingSource: "ORDERS" | "CURATED" = "CURATED";
    if (recentPaid >= minOrders) {
      const rows = (await db.query(
        `SELECT ${CARD_COLS}, t.score FROM (
            SELECT oi.meal_id, sum(oi.quantity)::float + COALESCE((SELECT sum(views) FROM meal_view_stats s WHERE s.meal_id = oi.meal_id AND s.day >= current_date - 1), 0) / 20.0 AS score
              FROM order_items oi JOIN orders o ON o.id = oi.order_id
             WHERE o.paid_at > now() - interval '48 hours' AND o.status NOT IN ('REJECTED','CANCELLED','EXPIRED') GROUP BY oi.meal_id) t
          JOIN meals m ON m.id = t.meal_id JOIN vendors v ON v.id = m.vendor_id LEFT JOIN categories c ON c.id = m.category_id ${DEAL_JOIN}
         WHERE ${SELLING} AND NOT m.is_archived ORDER BY t.score DESC LIMIT 12`)) as CardRow[];
      if (rows.length >= 3) { trending = rows.map((r) => cardDto(r, "TRENDING")); trendingSource = "ORDERS"; }
    }

    // Curated / sponsored meals (always labelled). Used as "Picked by ChooLink" and as the trending fallback.
    const featured = ((await db.query(
      `SELECT ${CARD_COLS}, p.label FROM promotions p JOIN ${CARD_FROM} ON m.id = p.meal_id
        WHERE p.kind = 'FEATURED_MEAL' AND p.is_active AND p.starts_at <= now() AND (p.ends_at IS NULL OR p.ends_at > now()) AND ${SELLING} AND NOT m.is_archived
        ORDER BY p.sort_order, p.created_at DESC LIMIT 12`)) as CardRow[]).map((r) => cardDto(r));
    if (trendingSource === "CURATED") trending = featured;

    // Popular: best sellers over 30 days among orders that were actually fulfilled; at least 3 orders per meal to count.
    const popular = ((await db.query(
      `SELECT ${CARD_COLS} FROM (
          SELECT oi.meal_id, count(DISTINCT o.id) AS orders FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.status = 'COMPLETED' AND o.completed_at > now() - interval '30 days' GROUP BY oi.meal_id HAVING count(DISTINCT o.id) >= 3) t
        JOIN meals m ON m.id = t.meal_id JOIN vendors v ON v.id = m.vendor_id LEFT JOIN categories c ON c.id = m.category_id ${DEAL_JOIN}
       WHERE ${SELLING} AND NOT m.is_archived ORDER BY t.orders DESC LIMIT 12`)) as CardRow[]).map((r) => cardDto(r, "POPULAR"));

    const vendors = (await db.query(
      `SELECT v.id, v.name, v.slug, v.logo_key, v.cover_key, v.town, v.area, p.label, ${SQL_CAN_ORDER} AS can_order
         FROM promotions p JOIN vendors v ON v.id = p.vendor_id
        WHERE p.kind = 'FEATURED_VENDOR' AND p.is_active AND p.starts_at <= now() AND (p.ends_at IS NULL OR p.ends_at > now()) AND ${SELLING}
        ORDER BY p.sort_order LIMIT 10`)) as { id: string; name: string; slug: string; logo_key: string | null; cover_key: string | null; town: string; area: string; label: string; can_order: boolean }[];

    const available = await this.searchMeals({ page: 1, limit: 20, skip: 0, availableOnly: true, sort: "recommended" });
    return {
      trending: { source: trendingSource, label: trendingSource === "ORDERS" ? "Trending now" : "Picked by ChooLink", items: trending },
      popular: { label: "Popular this month", items: popular },
      featured: { label: "Picked by ChooLink", items: featured },
      featuredVendors: vendors.map((v) => ({ id: v.id, name: v.name, slug: v.slug, logoUrl: resolveImageUrl(v.logo_key), coverUrl: resolveImageUrl(v.cover_key), town: v.town, area: v.area, isOpen: v.can_order, label: v.label })),
      categories: await this.categories(),
      availableNow: available.items,
    };
  },

  /** Cards for the given meals, in the given order. Meals that are archived or whose vendor is not selling are left out. */
  async cardsByMealIds(ids: string[]) {
    if (!ids.length) return [];
    await refreshRatingPolicy();
    const db = await getDataSource();
    const rows = (await db.query(`SELECT ${CARD_COLS} FROM ${CARD_FROM} WHERE ${SELLING} AND NOT m.is_archived AND m.id = ANY($1::uuid[])`, [ids])) as CardRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is CardRow => !!r).map((r) => cardDto(r));
  },

  /** The same vendor summary the vendors list uses, for the given vendors, in the given order (only vendors that are selling). */
  async vendorCardsByIds(ids: string[]) {
    if (!ids.length) return [];
    await refreshRatingPolicy();
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT v.id, v.name, v.slug, v.logo_key, v.cover_key, v.town, v.area, v.pickup_enabled, v.delivery_enabled, v.avg_prep_minutes, v.rating_count, v.rating_sum, ${SQL_CAN_ORDER} AS can_order,
              (SELECT count(*)::int FROM meals m WHERE m.vendor_id = v.id AND NOT m.is_archived) AS meal_count
         FROM vendors v WHERE ${SELLING} AND v.id = ANY($1::uuid[])`, [ids])) as
      { id: string; name: string; slug: string; logo_key: string | null; cover_key: string | null; town: string; area: string; pickup_enabled: boolean; delivery_enabled: boolean; avg_prep_minutes: number; can_order: boolean; rating_count: number; rating_sum: number; meal_count: number }[];
    const byId = new Map(rows.map((v) => [v.id, v]));
    return ids.map((id) => byId.get(id)).filter((v): v is NonNullable<typeof v> => !!v).map((v) => ({
      id: v.id, name: v.name, slug: v.slug, logoUrl: resolveImageUrl(v.logo_key), coverUrl: resolveImageUrl(v.cover_key), town: v.town, area: v.area,
      pickupEnabled: v.pickup_enabled, deliveryEnabled: v.delivery_enabled, avgPrepMinutes: v.avg_prep_minutes, isOpen: v.can_order, mealCount: v.meal_count, rating: ratingDto(v.rating_count, v.rating_sum) }));
  },

  async categories() {
    const db = await getDataSource();
    const rows = (await db.query(
      `SELECT c.id, c.name, c.slug, c.image_key, c.sort_order,
              (SELECT count(*)::int FROM meals m JOIN vendors v ON v.id = m.vendor_id WHERE m.category_id = c.id AND NOT m.is_archived AND ${SELLING}) AS meal_count
         FROM categories c WHERE c.is_active ORDER BY c.sort_order, c.name`)) as { id: string; name: string; slug: string; image_key: string | null; meal_count: number }[];
    return rows.map((c) => ({ id: c.id, name: c.name, slug: c.slug, imageUrl: resolveImageUrl(c.image_key), mealCount: c.meal_count }));
  },

  async searchMeals(s: MealSearch) {
    await refreshRatingPolicy();
    const db = await getDataSource();
    const where = [SELLING, "NOT m.is_archived"];
    const args: unknown[] = [];
    const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (s.q) {
      const p = add(`%${s.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`(m.name ILIKE ${p} OR v.name ILIKE ${p} OR m.description ILIKE ${p} OR c.name ILIKE ${p})`);
    }
    if (s.categoryId) where.push(`m.category_id = ${add(s.categoryId)}`);
    if (s.vendorId) where.push(`m.vendor_id = ${add(s.vendorId)}`);
    if (s.town) where.push(`lower(v.town) = lower(${add(s.town)})`);
    if (s.minPesewas !== undefined) where.push(`${EFFECTIVE_PRICE} >= ${add(s.minPesewas)}`);
    if (s.maxPesewas !== undefined) where.push(`${EFFECTIVE_PRICE} <= ${add(s.maxPesewas)}`);
    if (s.availableOnly) where.push(`m.is_available AND ${SQL_CAN_ORDER}`);
    if (s.pickup) where.push(`v.pickup_enabled`);
    if (s.delivery) where.push(`v.delivery_enabled`);
    const ranking = (!s.sort || s.sort === "recommended") && !s.vendorId ? String(await PlatformSettingService.value("marketplace.ranking")) : "POPULARITY";
    const fair = (!s.sort || s.sort === "recommended") && ranking === "FAIR_MIX" && !s.vendorId;
    const order = {
      recommended: `(m.is_available AND ${SQL_CAN_ORDER}) DESC, ${POPULARITY} DESC, m.created_at DESC`,
      popular: `${POPULARITY} DESC, m.created_at DESC`,
      newest: `m.created_at DESC`,
      price_asc: `${EFFECTIVE_PRICE} ASC, m.name`,
      price_desc: `${EFFECTIVE_PRICE} DESC, m.name`,
    }[s.sort ?? "recommended"];
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM ${CARD_FROM} WHERE ${w}`, args))[0].n;
    let rows: CardRow[];
    if (fair) {
      const hours = Number(await PlatformSettingService.value("marketplace.rotation_hours"));
      const newDays = Number(await PlatformSettingService.value("marketplace.new_vendor_days"));
      const bucket = Math.floor(Date.now() / (Math.max(1, hours) * 3_600_000));
      const seedP = `${add(`${s.seed ?? s.visitor ?? ""}:${bucket}`)}::text`;
      const newP = `${add(newDays)}`;
      const lift = Number(await PlatformSettingService.value("marketplace.rating_lift"));
      const minShow = Number(await PlatformSettingService.value("reviews.min_to_show"));
      const reviewsOn = (await PlatformSettingService.value("reviews.enabled")) === true ? 1 : 0;
      const fm = fairMixSql(seedP, newP, add(lift), add(minShow), add(reviewsOn));
      const inner = `SELECT ${CARD_COLS}${fm.cols} FROM ${CARD_FROM} WHERE ${w}`;
      rows = (await db.query(`SELECT * FROM (${fm.wrap(inner)}) y ORDER BY ${fm.order} LIMIT ${add(s.limit)} OFFSET ${add(s.skip)}`, args)) as CardRow[];
    } else {
      rows = (await db.query(`SELECT ${CARD_COLS} FROM ${CARD_FROM} WHERE ${w} ORDER BY ${order}, m.id LIMIT ${add(s.limit)} OFFSET ${add(s.skip)}`, args)) as CardRow[];
    }
    return { items: rows.map((r) => cardDto(r)), meta: buildPaginationMeta(total, s.page, s.limit) };
  },

  /** Meal page: photos, extras with availability, the vendor's storefront summary and delivery zones. Counts a view (once per visitor per 30 min). */
  async meal(mealId: string, viewerKey: string) {
    await refreshRatingPolicy();
    const db = await getDataSource();
    const meal = rowsOf<MealRow & DealCols & { category_name: string | null }>(await db.query(
      `SELECT m.*, c.name AS category_name, ${DEAL_COLS} FROM meals m JOIN vendors v ON v.id = m.vendor_id LEFT JOIN categories c ON c.id = m.category_id ${DEAL_JOIN}
        WHERE m.id = $1 AND NOT m.is_archived AND ${SELLING}`, [mealId]))[0];
    if (!meal) throw Errors.notFound("Meal");
    const [parts, vendor, hours, zones] = await Promise.all([
      loadMealParts(db, [meal.id]), loadVendor(db, meal.vendor_id), loadHours(db, meal.vendor_id),
      db.query(`SELECT * FROM delivery_zones WHERE vendor_id = $1 AND is_active ORDER BY sort_order, name`, [meal.vendor_id]) as Promise<ZoneRow[]>,
    ]);
    if (checkRateLimit(`meal-view:${mealId}:${viewerKey}`, 1, 30 * 60_000).allowed) {
      void db.query(`INSERT INTO meal_view_stats (meal_id, day, views) VALUES ($1, current_date, 1) ON CONFLICT (meal_id, day) DO UPDATE SET views = meal_view_stats.views + 1`, [mealId])
        .catch(() => undefined);
    }
    const v = publicVendorDto(vendor, hours);
    const dto = { ...mealDto(meal, parts.extras.get(meal.id) ?? [], parts.images.get(meal.id) ?? [], meal.category_name), ...dealFields(meal, meal.price_pesewas) };
    return {
      ...dto, available: meal.is_available && v.canOrder,
      vendor: { id: v.id, name: v.name, slug: v.slug, logoUrl: v.logoUrl, phone: v.phone, location: v.location, isOpen: v.isOpen, canOrder: v.canOrder,
        availability: v.availability, pickupEnabled: v.pickupEnabled, deliveryEnabled: v.deliveryEnabled, avgPrepMinutes: v.avgPrepMinutes, hours: v.hours },
      deliveryZones: vendor.delivery_enabled ? zones.map(zoneDto) : [],
    };
  },

  async vendors(q: { page: number; limit: number; skip: number; search?: string; town?: string; openNow?: boolean }) {
    await refreshRatingPolicy();
    const db = await getDataSource();
    const where = [SELLING]; const args: unknown[] = [];
    if (q.search) { args.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(v.name ILIKE $${args.length} OR v.area ILIKE $${args.length})`); }
    if (q.town) { args.push(q.town); where.push(`lower(v.town) = lower($${args.length})`); }
    if (q.openNow) where.push(SQL_CAN_ORDER);
    const w = where.join(" AND ");
    const total = rowsOf<{ n: number }>(await db.query(`SELECT count(*)::int AS n FROM vendors v WHERE ${w}`, args))[0].n;
    const rows = (await db.query(
      `SELECT v.id, v.name, v.slug, v.logo_key, v.cover_key, v.town, v.area, v.pickup_enabled, v.delivery_enabled, v.avg_prep_minutes, v.rating_count, v.rating_sum, ${SQL_CAN_ORDER} AS can_order,
              (SELECT count(*)::int FROM meals m WHERE m.vendor_id = v.id AND NOT m.is_archived) AS meal_count
         FROM vendors v WHERE ${w} ORDER BY ${SQL_CAN_ORDER} DESC, v.name LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, q.limit, q.skip])) as
      { id: string; name: string; slug: string; logo_key: string | null; cover_key: string | null; town: string; area: string; pickup_enabled: boolean; delivery_enabled: boolean; avg_prep_minutes: number; can_order: boolean; rating_count: number; rating_sum: number; meal_count: number }[];
    return {
      items: rows.map((v) => ({ id: v.id, name: v.name, slug: v.slug, logoUrl: resolveImageUrl(v.logo_key), coverUrl: resolveImageUrl(v.cover_key), town: v.town, area: v.area,
        pickupEnabled: v.pickup_enabled, deliveryEnabled: v.delivery_enabled, avgPrepMinutes: v.avg_prep_minutes, isOpen: v.can_order, mealCount: v.meal_count, rating: ratingDto(v.rating_count, v.rating_sum) })),
      meta: buildPaginationMeta(total, q.page, q.limit),
    };
  },

  /** Storefront: the vendor's details and full menu grouped by food category. */
  async storefront(slug: string) {
    await refreshRatingPolicy();
    const db = await getDataSource();
    const v = rowsOf<{ id: string }>(await db.query(`SELECT v.id FROM vendors v WHERE v.slug = $1 AND ${SELLING}`, [slug.toLowerCase()]))[0];
    if (!v) throw Errors.notFound("Vendor");
    const [vendor, hours, zones, meals] = await Promise.all([
      loadVendor(db, v.id), loadHours(db, v.id),
      db.query(`SELECT * FROM delivery_zones WHERE vendor_id = $1 AND is_active ORDER BY sort_order, name`, [v.id]) as Promise<ZoneRow[]>,
      db.query(`SELECT m.*, c.name AS category_name, c.sort_order AS category_sort, ${DEAL_COLS} FROM meals m LEFT JOIN categories c ON c.id = m.category_id ${DEAL_JOIN}
                 WHERE m.vendor_id = $1 AND NOT m.is_archived ORDER BY c.sort_order NULLS LAST, c.name, m.sort_order, m.name`, [v.id]) as Promise<(MealRow & DealCols & { category_name: string | null })[]>,
    ]);
    const parts = await loadMealParts(db, meals.map((m) => m.id));
    const pub = publicVendorDto(vendor, hours);
    const sections = new Map<string, { categoryId: string | null; categoryName: string; meals: (ReturnType<typeof mealDto> & ReturnType<typeof dealFields>)[] }>();
    for (const m of meals) {
      const key = m.category_id ?? "other";
      if (!sections.has(key)) sections.set(key, { categoryId: m.category_id, categoryName: m.category_name ?? "More from this vendor", meals: [] });
      sections.get(key)!.meals.push({ ...mealDto(m, parts.extras.get(m.id) ?? [], parts.images.get(m.id) ?? [], m.category_name), ...dealFields(m, m.price_pesewas), isArchived: false });
    }
    return { vendor: pub, deliveryZones: vendor.delivery_enabled ? zones.map(zoneDto) : [], menu: [...sections.values()] };
  },
};
