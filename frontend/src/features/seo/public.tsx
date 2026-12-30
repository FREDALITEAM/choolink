import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/seo/JsonLd";
import { MealGrid } from "@/components/customer/MealCards";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import type { CardDto, HomeDto, StorefrontDto } from "@/lib/api/types/marketplace";
import { formatGhs } from "@/lib/format/money";
import { publicGet, publicList } from "@/lib/marketplace/server";
import { LANDINGS, type SeoFaq, type SeoLanding } from "./content";
import { getSeoIndex, seoPaths, SITE_URL, slugify, type SeoIndex, type SeoMeal } from "@/lib/seo/site";

const canonical = (path: string) => `${SITE_URL()}${path}`;

function faqSchema(faq: SeoFaq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: canonical(item.path),
    })),
  };
}

export function Breadcrumbs({ items }: { items: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[13px] text-ink-muted">
      <ol className="flex flex-wrap items-center gap-2">
        {items.map((item, index) => (
          <li key={`${item.path}:${item.name}`} className="flex items-center gap-2">
            {index ? <span aria-hidden>/</span> : null}
            {index === items.length - 1 ? (
              <span aria-current="page">{item.name}</span>
            ) : (
              <Link href={item.path as Route} className="font-semibold text-navy underline">
                {item.name}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ListingCards({ meals }: { meals: CardDto[] }) {
  if (!meals.length) return null;
  return (
    <section aria-labelledby="live-meals" className="flex flex-col gap-4">
      <h2 id="live-meals" className="text-[22px] leading-7 font-bold text-navy">
        Live meals from local vendors
      </h2>
      <MealGrid meals={meals.slice(0, 12)} priorityCount={2} />
    </section>
  );
}

async function loadCards(query: string): Promise<CardDto[]> {
  try {
    const result = await publicList<CardDto>(`marketplace/meals?${query}`);
    return result?.items ?? [];
  } catch {
    return [];
  }
}

async function loadLandingSeoMeals(slug: string): Promise<SeoMeal[]> {
  if (slug === "food-open-now") return [];
  const index = await getSeoIndex().catch(() => null);
  const liveMeals = index?.meals.filter((meal) =>
    slug === "cheap-food" ? Number(meal.priceGhs) < 50 : true,
  ) ?? [];
  if (slug === "cheap-food") liveMeals.sort((a, b) => Number(a.priceGhs) - Number(b.priceGhs));
  return liveMeals.slice(0, 12);
}

export async function landingMetadata(slug: string): Promise<Metadata> {
  const page = LANDINGS[slug];
  if (!page) return { title: "Not found", robots: { index: false, follow: true } };
  const [meals, vendors] = await Promise.all([
    loadCards(page.query),
    slug === "sell-on-choolink"
      ? getSeoIndex().then((index) => index.vendors.filter((vendor) => vendor.mealCount > 0)).catch(() => [])
      : Promise.resolve([]),
  ]);
  const liveMeals = meals.length ? meals : await loadLandingSeoMeals(slug);
  const hasLiveContent = liveMeals.length > 0 || vendors.length > 0;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: canonical(page.path) },
    ...(!hasLiveContent ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title: page.title, description: page.description, url: canonical(page.path) },
  };
}

export async function SeoLandingPage({ slug }: { slug: string }) {
  const page = LANDINGS[slug];
  if (!page) notFound();
  const [visibleMeals, seoMeals, index] = await Promise.all([
    loadCards(page.query),
    loadLandingSeoMeals(slug),
    slug === "sell-on-choolink" || slug === "food-near-me"
      ? getSeoIndex().catch(() => null)
      : Promise.resolve(null),
  ]);
  const liveVendors = index?.vendors.filter((vendor) => vendor.mealCount > 0) ?? [];
  const relatedVendors = liveVendors.slice(0, slug === "sell-on-choolink" ? 12 : 6);
  const listedMeals = visibleMeals.length ? visibleMeals : seoMeals;
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: listedMeals.map((meal, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: canonical(seoPaths.meal(meal.id)),
      name: meal.name,
    })),
  };
  const crumbs = [{ name: "Home", path: "/" }, { name: page.title, path: page.path }];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6 md:py-10">
      <Breadcrumbs items={crumbs} />
      <JsonLd value={breadcrumbSchema(crumbs)} />
      <JsonLd value={itemList} />
      <JsonLd value={faqSchema(page.faq)} />
      <header className="flex flex-col gap-4 rounded-2xl bg-brand-navy p-6 text-white shadow-raised sm:p-9">
        <p className="text-[12px] font-bold tracking-[0.14em] text-gold uppercase">ChooLink · Ghana</p>
        <h1 className="max-w-3xl text-[32px] leading-[1.08] font-extrabold tracking-tight sm:text-[42px]">
          {page.h1}
        </h1>
        <p className="max-w-3xl text-[15px] leading-6 text-white/80">{page.description}</p>
      </header>
      <div className="flex max-w-4xl flex-col gap-5">
        {page.intro.map((paragraph) => (
          <p key={paragraph.slice(0, 40)} className="text-[16px] leading-7 text-ink">
            {paragraph}
          </p>
        ))}
      </div>
      {visibleMeals.length ? <ListingCards meals={visibleMeals} /> : <SeoMealCards meals={seoMeals} />}
      {relatedVendors.length ? (
        <section aria-labelledby="landing-vendors" className="flex flex-col gap-3">
          <h2 id="landing-vendors" className="text-[22px] font-bold text-navy">Local kitchens on ChooLink</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {relatedVendors.map((vendor) => (
              <li key={vendor.slug} className="rounded-xl border border-line bg-white p-4">
                <Link href={seoPaths.vendor(vendor.slug) as Route} className="font-bold text-navy underline">{vendor.name}</Link>
                <p className="mt-1 text-[14px] text-ink-muted">{vendor.area}, {vendor.town}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {slug === "food-near-me" && index?.places.length ? (
        <PlaceLinks places={index.places} title="Browse food by town and area" />
      ) : null}
      {slug === "about" ? <OrganizationSchema /> : null}
      <FaqSection items={page.faq} />
      <RelatedLinks links={page.related} />
    </main>
  );
}

function seoMealToCard(meal: SeoMeal): CardDto {
  return {
    id: meal.id,
    name: meal.name,
    priceGhs: meal.priceGhs,
    imageUrl: meal.imageUrl,
    categoryId: null,
    categoryName: null,
    hasExtras: false,
    available: true,
    soldOut: false,
    storeOpen: true,
    pickupEnabled: false,
    deliveryEnabled: false,
    vendor: {
      id: meal.vendorSlug,
      name: meal.vendorName,
      slug: meal.vendorSlug,
      logoUrl: null,
      town: meal.town,
      area: meal.area,
      rating: null,
    },
    label: null,
  };
}

export function FaqSection({ items }: { items: SeoFaq[] }) {
  return (
    <section aria-labelledby="faq-title" className="flex flex-col gap-3">
      <h2 id="faq-title" className="text-[22px] leading-7 font-bold text-navy">
        Frequently asked questions
      </h2>
      <dl className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white px-4">
        {items.map((item) => (
          <div key={item.question} className="flex flex-col gap-1 py-4">
            <dt className="font-bold text-navy">{item.question}</dt>
            <dd className="text-[15px] leading-6 text-ink-muted">{item.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RelatedLinks({ links }: { links: SeoLanding["related"] }) {
  return (
    <nav aria-label="Related food guides" className="flex flex-col gap-3">
      <h2 className="text-[20px] font-bold text-navy">Explore more on ChooLink</h2>
      <ul className="flex flex-wrap gap-3">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href as Route} className="font-semibold text-navy underline">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function PlaceLinks({ places, title }: { places: SeoIndex["places"]; title: string }) {
  const towns = [...new Set(places.filter((p) => p.vendorCount > 0).map((p) => p.town))];
  return (
    <section aria-labelledby="place-links" className="flex flex-col gap-3">
      <h2 id="place-links" className="text-[22px] leading-7 font-bold text-navy">{title}</h2>
      <ul className="flex flex-wrap gap-3">
        {towns.slice(0, 24).map((town) => (
          <li key={town}>
            <Link href={seoPaths.town(town) as Route} className="font-semibold text-navy underline">
              Food in {town}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export async function CategorySeoPage({
  slug,
  town,
}: {
  slug: string;
  town?: string;
}) {
  const normalized = slugify(slug);
  const index = await getSeoIndex().catch(() => null);
  const category = index?.categories.find((item) => slugify(item.slug) === normalized);
  if (!category) notFound();
  const meals = index?.meals.filter(
    (meal) =>
      slugify(meal.categorySlug ?? "") === normalized &&
      (!town || slugify(meal.town) === slugify(town)),
  ) ?? [];
  const city = town
    ? index?.places.find((place) => slugify(place.town) === slugify(town))?.town ?? town
    : null;
  const title = city ? `${category.name} in ${city}` : category.name;
  const path = city ? seoPaths.categoryTown(category.slug, city) : seoPaths.category(category.slug);
  const crumbs = [
    { name: "Home", path: "/" },
    { name: "Food", path: "/explore" },
    ...(city ? [{ name: category.name, path: seoPaths.category(category.slug) }] : []),
    { name: title, path },
  ];
  const cards = meals.slice(0, 12).map(seoMealToCard);
  const faq = [
    { question: `Where can I order ${category.name.toLowerCase()}?`, answer: `Browse current ${category.name.toLowerCase()} meals and open a vendor page to confirm its location, price, and ordering options.` },
    { question: `Can I pick up ${category.name.toLowerCase()}?`, answer: "Pickup depends on the vendor. Check its storefront and the options offered when you place an order." },
  ];
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 md:py-10">
      <Breadcrumbs items={crumbs} />
      <JsonLd value={breadcrumbSchema(crumbs)} />
      <JsonLd value={faqSchema(faq)} />
      <JsonLd value={{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: cards.map((m, i) => ({ "@type": "ListItem", position: i + 1, url: canonical(`/meals/${m.id}`), name: m.name })) }} />
      <header className="flex flex-col gap-3">
        <h1 className="text-[32px] leading-tight font-extrabold text-navy">{title}</h1>
        <p className="max-w-3xl text-[16px] leading-7 text-ink">
          {category.description ?? `Discover ${category.name.toLowerCase()} from kitchens listed on ChooLink.`}
          {" "}Compare the current menu details and prices, then check each vendor’s location and availability before ordering.
        </p>
      </header>
      {meals.length > 0 ? (
        <SeoMealCards meals={meals} />
      ) : (
        <EmptyState
          headingLevel={2}
          title={`${category.name} meals are coming soon`}
          description={`There aren't any ${category.name.toLowerCase()} meals${city ? ` in ${city}` : ""} on ChooLink just yet. We're adding new dishes all the time, so check back soon.`}
          action={
            <Button asChild variant="outline">
              <Link href={"/explore" as Route}>Explore all meals</Link>
            </Button>
          }
          className="rounded-2xl border border-line bg-white py-12"
        />
      )}
      <FaqSection items={faq} />
      <RelatedLinks links={[{ href: "/food-near-me", label: "Find food near you" }, { href: "/cheap-food", label: "Affordable meals" }, { href: "/food-delivery", label: "Food delivery" }]} />
    </main>
  );
}

function SeoMealCards({ meals }: { meals: SeoMeal[] }) {
  return (
    <section aria-label="Live meals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {meals.slice(0, 24).map((meal) => (
        <article key={meal.id} className="overflow-hidden rounded-xl border border-line bg-white shadow-card">
          <div className="group block">
            {meal.imageUrl ? (
              <Image
                src={meal.imageUrl}
                alt={`${meal.name} from ${meal.vendorName}, ${meal.area}`}
                width={640}
                height={420}
                sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                className="aspect-[3/2] w-full object-cover"
              />
            ) : (
              <div className="aspect-[3/2] bg-navy-50" aria-hidden />
            )}
            <div className="flex flex-col gap-1 p-4">
              <h2 className="font-bold text-navy group-hover:underline">
                <Link href={seoPaths.meal(meal.id) as Route}>{meal.name}</Link>
              </h2>
              <p className="text-[13px] text-ink-muted">
                <Link href={seoPaths.vendor(meal.vendorSlug) as Route} className="underline">{meal.vendorName}</Link>
                {" · "}{meal.area}, {meal.town}
              </p>
              <p className="font-semibold tabular-nums text-navy">{formatGhs(meal.priceGhs)}</p>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

export async function PlaceSeoPage({
  town,
  area,
}: {
  town: string;
  area?: string;
}) {
  const index = await getSeoIndex().catch(() => null);
  if (!index) notFound();
  const places = index.places.filter(
    (place) =>
      slugify(place.town) === slugify(town) &&
      (!area || slugify(place.area) === slugify(area)),
  );
  const place = places.find((item) => item.vendorCount > 0);
  if (!place) notFound();
  const vendors = index.vendors.filter(
    (vendor) =>
      slugify(vendor.town) === slugify(place.town) &&
      (!area || slugify(vendor.area) === slugify(place.area)),
  );
  const meals = index.meals.filter(
    (meal) =>
      slugify(meal.town) === slugify(place.town) &&
      (!area || slugify(meal.area) === slugify(place.area)),
  );
  const title = area ? `Food in ${place.area}, ${place.town}` : `Food in ${place.town}`;
  const path = area ? seoPaths.area(place.town, place.area) : seoPaths.town(place.town);
  const crumbs = [{ name: "Home", path: "/" }, { name: "Food near you", path: "/food-near-me" }, { name: title, path }];
  const categories = [...new Set(meals.map((meal) => meal.categorySlug).filter((value): value is string => Boolean(value)))];
  const faq = [
    { question: `Where can I order food in ${place.area}, ${place.town}?`, answer: `Browse the vendors and live meal listings on this page. Open a storefront to check its exact location and current service options.` },
    { question: `Is food delivery available in ${place.town}?`, answer: "Delivery areas vary by vendor. Check the specific store and confirm your address at checkout." },
  ];
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 md:py-10">
      <Breadcrumbs items={crumbs} />
      <JsonLd value={breadcrumbSchema(crumbs)} />
      <JsonLd value={faqSchema(faq)} />
      <JsonLd value={{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: vendors.map((vendor, i) => ({ "@type": "ListItem", position: i + 1, url: canonical(seoPaths.vendor(vendor.slug)), name: vendor.name })) }} />
      <header className="flex flex-col gap-3">
        <h1 className="text-[32px] leading-tight font-extrabold text-navy">{title}</h1>
        <p className="max-w-3xl text-[16px] leading-7 text-ink">
          Find current food listings from ChooLink vendors in {place.area}, {place.town}. Explore local menus, compare real prices, and check each kitchen’s location and availability. Pickup or delivery options depend on the vendor.
        </p>
      </header>
      <section aria-labelledby="place-vendors" className="flex flex-col gap-4">
        <h2 id="place-vendors" className="text-[22px] font-bold text-navy">Local vendors</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vendors.map((vendor) => (
            <li key={vendor.slug} className="rounded-xl border border-line bg-white p-4">
              <Link href={seoPaths.vendor(vendor.slug) as Route} className="font-bold text-navy underline">
                {vendor.name}
              </Link>
              <p className="mt-1 text-[14px] text-ink-muted">{vendor.area}, {vendor.town} · {vendor.mealCount} meals</p>
              {vendor.description ? <p className="mt-2 text-[14px] leading-5 text-ink">{vendor.description}</p> : null}
            </li>
          ))}
        </ul>
      </section>
      <SeoMealCards meals={meals} />
      {categories.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-[22px] font-bold text-navy">Food categories in {place.town}</h2>
          <ul className="flex flex-wrap gap-3">
            {categories.map((categorySlug) => {
              const category = index.categories.find((item) => slugify(item.slug) === slugify(categorySlug));
              return category ? <li key={category.slug}><Link className="font-semibold text-navy underline" href={seoPaths.categoryTown(category.slug, place.town) as Route}>{category.name} in {place.town}</Link></li> : null;
            })}
          </ul>
        </section>
      ) : null}
      <FaqSection items={faq} />
    </main>
  );
}

export function OrganizationSchema() {
  const sameAs = [
    process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK,
    process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM,
    process.env.NEXT_PUBLIC_SOCIAL_TIKTOK,
  ].filter((value): value is string => Boolean(value));
  return (
    <JsonLd
      value={{
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "ChooLink",
        url: SITE_URL(),
        logo: `${SITE_URL()}/icons/icon-512.png`,
        ...(sameAs.length ? { sameAs } : {}),
      }}
    />
  );
}

export function WebsiteSchema() {
  return (
    <>
      <OrganizationSchema />
      <JsonLd
        value={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "ChooLink",
          url: SITE_URL(),
          potentialAction: {
            "@type": "SearchAction",
            target: `${SITE_URL()}/search?q={search_term_string}`,
            "query-input": "required name=search_term_string",
          },
        }}
      />
    </>
  );
}

export function VendorSchema({ data }: { data: StorefrontDto }) {
  const { vendor, menu } = data;
  const menuSections = menu.map((section) => ({
    "@type": "MenuSection",
    name: section.categoryName,
    hasMenuItem: section.meals.map((meal) => ({
      "@type": "MenuItem",
      name: meal.name,
      description: meal.description ?? undefined,
      offers: { "@type": "Offer", price: meal.priceGhs, priceCurrency: "GHS" },
      url: canonical(seoPaths.meal(meal.id)),
    })),
  }));
  return (
    <JsonLd
      value={{
        "@context": "https://schema.org",
        "@type": "Restaurant",
        name: vendor.name,
        ...([vendor.coverUrl, vendor.logoUrl].some(Boolean)
          ? {
              image: [vendor.coverUrl, vendor.logoUrl].filter(
                (image): image is string => Boolean(image),
              ),
            }
          : {}),
        address: {
          "@type": "PostalAddress",
          addressLocality: vendor.location.town,
          addressRegion: vendor.location.region,
          addressCountry: "GH",
        },
        servesCuisine: [...new Set(menu.map((section) => section.categoryName))],
        priceRange: menu.flatMap((section) => section.meals).length
          ? `${formatGhs(Math.min(...menu.flatMap((section) => section.meals).map((meal) => Number(meal.priceGhs))).toFixed(2))}–${formatGhs(Math.max(...menu.flatMap((section) => section.meals).map((meal) => Number(meal.priceGhs))).toFixed(2))}`
          : undefined,
        url: canonical(seoPaths.vendor(vendor.slug)),
        hasMenu: { "@type": "Menu", hasMenuSection: menuSections },
      }}
    />
  );
}

export function MealSchema({
  meal,
  area,
  vendorName,
}: {
  meal: { id: string; name: string; description: string | null; priceGhs: string; images: { url: string | null; cardUrl: string | null }[] };
  area: string;
  vendorName: string;
}) {
  const path = seoPaths.meal(meal.id);
  const crumbs = [{ name: "Home", path: "/" }, { name: vendorName, path: "/vendors" }, { name: meal.name, path }];
  return (
    <>
      <JsonLd value={breadcrumbSchema(crumbs)} />
      <JsonLd
        value={{
          "@context": "https://schema.org",
          "@type": "MenuItem",
          name: meal.name,
          description: meal.description ?? undefined,
          image: meal.images[0]?.url ?? meal.images[0]?.cardUrl ?? undefined,
          offers: {
            "@type": "Offer",
            price: meal.priceGhs,
            priceCurrency: "GHS",
            url: canonical(path),
          },
          seller: { "@type": "Restaurant", name: vendorName, areaServed: area },
        }}
      />
    </>
  );
}

export function StaticLandingMeta(slug: string): SeoLanding | null {
  return LANDINGS[slug] ?? null;
}

export async function homepageData() {
  try {
    return await publicGet<HomeDto>("marketplace/home");
  } catch {
    return null;
  }
}
