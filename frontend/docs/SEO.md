# ChooLink SEO implementation

## Public page map

- `/`: ordering food online in Ghana, with live meals, popular meals, categories, places, and FAQs.
- `/order-food-online`: order/buy/get food online and food app Ghana searches.
- `/food-delivery`: food delivery near me, delivery to me, and delivery in major towns.
- `/pickup`: serve-yourself, collection, takeaway, and order-ahead searches.
- `/pay-for-me`: buying or sending a meal for another person.
- `/ask-the-community`: community meal requests and honest contribution information.
- `/food-near-me`: live place links and server-rendered town/area discovery.
- `/cheap-food`: meals sorted by real GH₵ price; only meals under GH₵50 are promoted as cheap.
- `/food-open-now`: live availability-oriented discovery.
- `/about`: brand, organization, and ChooLink overview.
- `/sell-on-choolink`: vendor acquisition for Ghanaian kitchens and home cooks.
- `/food/{categorySlug}`: live categories from the public SEO index.
- `/food/{categorySlug}/in/{town}`: category × town combinations with at least two live meals.
- `/food-in/{town}` and `/food-in/{town}/{area}`: live place pages with vendors, meals, categories, and FAQs.
- `/vendors/{slug}`: vendor menu/storefront pages with live location and menu data.
- `/meals/{id}`: individual meal pages with price, vendor, image, and order information.
- `/search?q=`: crawlable form and internal links, but marked `noindex,follow`.

Pages with no live backing listings are returned as noindex; category × town pages require at least two meals and place pages require at least one vendor. Generated routes use the shared slug function and canonical URL helper.

## Keyword ownership

The complete intent-to-page map is maintained in [`seo-keywords.md`](./seo-keywords.md). It assigns one primary page to each major search intent and prevents overlapping main phrases.

## Search Console launch

1. Set `NEXT_PUBLIC_SITE_URL` to the public HTTPS origin, for example `https://choolink.com`.
2. In Google Search Console, add the domain property `choolink.com` and verify it by the recommended DNS TXT record.
3. Deploy the Next.js app and confirm `/robots.txt`, `/sitemap.xml`, and all child sitemap URLs return HTTP 200 with valid XML.
4. Submit `https://<domain>/sitemap.xml` in Sitemaps.
5. Request indexing for `/`, `/order-food-online`, `/food-delivery`, `/pickup`, `/pay-for-me`, `/ask-the-community`, `/food-near-me`, `/cheap-food`, `/food-open-now`, `/about`, and `/sell-on-choolink`.
6. Add a Google verification token to `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` if using the HTML meta verification method.

## Owner configuration

The following deployment values must be set by the owner:

- `NEXT_PUBLIC_SITE_URL`: canonical production origin.
- `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`: optional Google Search Console verification token.
- `NEXT_PUBLIC_SOCIAL_FACEBOOK`: Facebook organization URL.
- `NEXT_PUBLIC_SOCIAL_INSTAGRAM`: Instagram organization URL.
- `NEXT_PUBLIC_SOCIAL_TIKTOK`: TikTok organization URL.

If no social URLs are configured, placeholders should not be presented as real profiles. The Organization schema currently excludes `sameAs` when no public profile URLs are configured.

## Structured data and crawl controls

The layout emits Organization and WebSite JSON-LD. Landing, category, place, vendor, and meal templates emit page-specific server-rendered JSON-LD. Ratings are omitted unless real rating fields are supplied by the API. The sitemap is partitioned into static, category, place, vendor, and 10,000-meal chunks.

Private routes are disallowed in robots and excluded from the sitemap. Search is disallowed from crawling and marked noindex while remaining followable.
