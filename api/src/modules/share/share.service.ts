import { randomInt } from "node:crypto";
import { getDataSource } from "@/database/data-source";
import { env } from "@/config/env";
import { Errors } from "@/lib/errors/errors";
import { pesewasToGhs, rowsOf } from "@/lib/money/money";
import { resolveImageUrl } from "@/lib/storage/imageUrl";
import { checkRateLimit } from "@/lib/rateLimit/inMemoryRateLimiter";
import { PlatformSettingService } from "@/modules/platform-setting/platform-setting.service";
import { ratingDto, refreshRatingPolicy } from "@/modules/review/rating";

/**
 * Share links. Every selling vendor and live meal can get one short code (made once, on first request, and never changed), so a link
 * posted on WhatsApp, Instagram or TikTok keeps working. The short link is `${FRONTEND_URL}/s/{code}`; the web app resolves it with
 * GET /s/{code} (store or meal to open + the data for the link preview) and counts the visit with ?count=1 (people's browsers only,
 * not the preview bots). A visit is counted once per visitor per link per hour. `sharing.enabled` stops new links being made; links
 * already out in the world keep working.
 */
const SELLING = `v.status = 'VERIFIED' AND v.payout_status = 'ACTIVE'`;
const ALPHABET = "23456789abcdefghijkmnpqrstuvwxyz"; // no 0/o/1/l: easy to read out loud
const newCode = (len = 7) => Array.from({ length: len }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const shortUrl = (code: string) => `${env.frontendUrl}/s/${code}`;
const whatsapp = (text: string, url: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
const clip = (s: string | null | undefined, n: number) => (s ? (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s) : null);

async function linkCode(kind: "VENDOR" | "MEAL", id: string): Promise<string> {
  const db = await getDataSource();
  const col = kind === "VENDOR" ? "vendor_id" : "meal_id";
  for (let attempt = 0; attempt < 8; attempt++) {
    const have = rowsOf<{ code: string }>(await db.query(`SELECT code FROM share_links WHERE ${col} = $1`, [id]))[0];
    if (have) return have.code;
    const made = rowsOf<{ code: string }>(await db.query(`INSERT INTO share_links (code, kind, ${col}) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING code`, [newCode(), kind, id]))[0];
    if (made) return made.code; // else: someone made this link first (re-read it) or the code was taken (try another)
  }
  throw Errors.invalidState("Could not make a share link right now. Try again.");
}

async function assertOn() { if ((await PlatformSettingService.value("sharing.enabled")) !== true) throw Errors.invalidState("Sharing is switched off at the moment"); }

type Vendor = { id: string; name: string; slug: string; description: string | null; town: string; area: string; logo_key: string | null; cover_key: string | null; rating_count: number; rating_sum: number };

function vendorPayload(v: Vendor, code: string) {
  const rating = ratingDto(v.rating_count, v.rating_sum);
  const url = shortUrl(code);
  const text = `${v.name} (${v.area}, ${v.town}) on ChooLink${rating ? ` - ${rating.average} stars` : ""}. Order food online:`;
  return { kind: "VENDOR" as const, code, shortUrl: url, title: `${v.name} on ChooLink`, text, imageUrl: resolveImageUrl(v.cover_key ?? v.logo_key), whatsappUrl: whatsapp(text, url), target: { vendorSlug: v.slug } };
}

export const ShareService = {
  async forVendor(slug: string) {
    await assertOn(); await refreshRatingPolicy();
    const db = await getDataSource();
    const v = rowsOf<Vendor>(await db.query(`SELECT v.id, v.name, v.slug, v.description, v.town, v.area, v.logo_key, v.cover_key, v.rating_count, v.rating_sum FROM vendors v WHERE v.slug = $1 AND ${SELLING}`, [slug.toLowerCase()]))[0];
    if (!v) throw Errors.notFound("Vendor");
    return vendorPayload(v, await linkCode("VENDOR", v.id));
  },

  async forMeal(mealId: string) {
    await assertOn();
    const db = await getDataSource();
    const m = rowsOf<{ id: string; name: string; price_pesewas: number; vendor_name: string; vendor_slug: string; area: string; town: string; logo_key: string | null; image_key: string | null }>(await db.query(
      `SELECT m.id, m.name, m.price_pesewas, v.name AS vendor_name, v.slug AS vendor_slug, v.area, v.town, v.logo_key,
              (SELECT card_key FROM meal_images i WHERE i.meal_id = m.id ORDER BY sort_order, created_at LIMIT 1) AS image_key
         FROM meals m JOIN vendors v ON v.id = m.vendor_id WHERE m.id = $1 AND NOT m.is_archived AND ${SELLING}`, [mealId]))[0];
    if (!m) throw Errors.notFound("Meal");
    const code = await linkCode("MEAL", m.id); const url = shortUrl(code);
    const text = `${m.name} - GH₵${pesewasToGhs(m.price_pesewas)} from ${m.vendor_name} (${m.area}, ${m.town}) on ChooLink:`;
    return { kind: "MEAL" as const, code, shortUrl: url, title: `${m.name} from ${m.vendor_name}`, text, imageUrl: resolveImageUrl(m.image_key ?? m.logo_key), whatsappUrl: whatsapp(text, url), target: { mealId: m.id, vendorSlug: m.vendor_slug } };
  },

  /** The web app resolves a short link: what to open and what the link preview should say. `count` records one visit (once per visitor per link per hour). */
  async resolve(code: string, opts: { count: boolean; visitor: string }) {
    if (!/^[a-z0-9]{4,12}$/.test(code)) throw Errors.notFound("Link");
    await refreshRatingPolicy();
    const db = await getDataSource();
    const l = rowsOf<{ id: string; kind: "VENDOR" | "MEAL"; meal_id: string | null; vendor_id: string | null }>(await db.query(`SELECT id, kind, meal_id, vendor_id FROM share_links WHERE code = $1`, [code]))[0];
    if (!l) throw Errors.notFound("Link");
    let out: { kind: "VENDOR" | "MEAL"; target: Record<string, string>; preview: { title: string; description: string | null; imageUrl: string | null } };
    if (l.kind === "VENDOR") {
      const v = rowsOf<Vendor>(await db.query(`SELECT v.id, v.name, v.slug, v.description, v.town, v.area, v.logo_key, v.cover_key, v.rating_count, v.rating_sum FROM vendors v WHERE v.id = $1 AND ${SELLING}`, [l.vendor_id]))[0];
      if (!v) throw Errors.notFound("Link");
      const r = ratingDto(v.rating_count, v.rating_sum);
      out = { kind: "VENDOR", target: { vendorSlug: v.slug }, preview: { title: `${v.name} on ChooLink`, description: clip(v.description, 160) ?? `Order food from ${v.name} in ${v.area}, ${v.town}.${r ? ` Rated ${r.average} by ${r.count} customers.` : ""}`, imageUrl: resolveImageUrl(v.cover_key ?? v.logo_key) } };
    } else {
      const m = rowsOf<{ id: string; name: string; description: string | null; price_pesewas: number; vendor_name: string; vendor_slug: string; area: string; town: string; logo_key: string | null; image_key: string | null }>(await db.query(
        `SELECT m.id, m.name, m.description, m.price_pesewas, v.name AS vendor_name, v.slug AS vendor_slug, v.area, v.town, v.logo_key,
                (SELECT card_key FROM meal_images i WHERE i.meal_id = m.id ORDER BY sort_order, created_at LIMIT 1) AS image_key
           FROM meals m JOIN vendors v ON v.id = m.vendor_id WHERE m.id = $1 AND NOT m.is_archived AND ${SELLING}`, [l.meal_id]))[0];
      if (!m) throw Errors.notFound("Link");
      out = { kind: "MEAL", target: { mealId: m.id, vendorSlug: m.vendor_slug }, preview: { title: `${m.name} from ${m.vendor_name}`, description: clip(m.description, 140) ?? `GH₵${pesewasToGhs(m.price_pesewas)} from ${m.vendor_name}, ${m.area}, ${m.town}. Order on ChooLink.`, imageUrl: resolveImageUrl(m.image_key ?? m.logo_key) } };
    }
    if (opts.count && checkRateLimit(`share-click:${code}:${opts.visitor}`, 1, 3_600_000).allowed) {
      await db.query(`INSERT INTO share_link_clicks (link_id, day, clicks) VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 1) ON CONFLICT (link_id, day) DO UPDATE SET clicks = share_link_clicks.clicks + 1`, [l.id]);
    }
    return out;
  },

  /** The store's own view: its link, how often it was opened, and its most opened meal links. */
  async vendorOverview(vendorId: string, days = 30) {
    const db = await getDataSource();
    const v = rowsOf<{ slug: string }>(await db.query(`SELECT slug FROM vendors WHERE id = $1`, [vendorId]))[0];
    if (!v) throw Errors.notFound("Vendor");
    const enabled = (await PlatformSettingService.value("sharing.enabled")) === true;
    const store = enabled ? await this.forVendor(v.slug).catch(() => null) : null; // a store that is not selling yet has nothing to share
    const clicks = async (linkWhere: string, arg: string) => rowsOf<{ clicks: number }>(await db.query(
      `SELECT COALESCE(sum(c.clicks), 0)::int AS clicks FROM share_links l JOIN share_link_clicks c ON c.link_id = l.id WHERE ${linkWhere} AND c.day > (now() AT TIME ZONE 'UTC')::date - $2::int`, [arg, days]))[0].clicks;
    const top = rowsOf<{ meal_id: string; name: string; code: string; clicks: number; price_pesewas: number; vendor_name: string; area: string; town: string }>(await db.query(
      `SELECT l.meal_id, m.name, l.code, COALESCE(sum(c.clicks), 0)::int AS clicks, m.price_pesewas, v.name AS vendor_name, v.area, v.town
         FROM share_links l JOIN meals m ON m.id = l.meal_id AND m.vendor_id = $1 AND NOT m.is_archived JOIN vendors v ON v.id = m.vendor_id
         JOIN share_link_clicks c ON c.link_id = l.id AND c.day > (now() AT TIME ZONE 'UTC')::date - $2::int
        GROUP BY l.meal_id, m.name, l.code, m.price_pesewas, v.name, v.area, v.town ORDER BY 4 DESC, m.name LIMIT 10`, [vendorId, days]));
    return {
      enabled, periodDays: days,
      store: store ? { shortUrl: store.shortUrl, whatsappUrl: store.whatsappUrl, text: store.text, clicks: await clicks("l.vendor_id = $1", vendorId) } : null,
      mealClicks: await clicks("l.meal_id IN (SELECT id FROM meals WHERE vendor_id = $1)", vendorId),
      topMeals: top.map((t) => {
        const text = `${t.name} - GH₵${pesewasToGhs(t.price_pesewas)} from ${t.vendor_name} (${t.area}, ${t.town}) on ChooLink:`;
        return { mealId: t.meal_id, name: t.name, shortUrl: shortUrl(t.code), text, whatsappUrl: whatsapp(text, shortUrl(t.code)), clicks: t.clicks };
      }),
    };
  },
};
