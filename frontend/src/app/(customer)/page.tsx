import type { Route } from "next";
import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowUpRight,
  HandCoins,
  HeartHandshake,
  Share2,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { BuyerHomeLanding } from "@/components/customer/BuyerHomeLanding";
import { HomeHero } from "@/components/customer/HomeHero";
import { SellBanner } from "@/components/customer/SellBanner";
import { LoadFailed } from "@/components/customer/LoadFailed";
import { MealGrid, MealRow } from "@/components/customer/MealCards";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { VendorCard } from "@/components/shared/VendorCard";
import { RequestCard } from "@/features/community/RequestCard";
import type { HomeDto } from "@/lib/api/types/marketplace";
import type { CommunityRequestDto } from "@/lib/api/types/community";
import { publicGet, publicList } from "@/lib/marketplace/server";
import { getSeoIndex, seoPaths, SITE_URL } from "@/lib/seo/site";
import { FaqSection } from "@/features/seo/public";
import { JsonLd } from "@/components/seo/JsonLd";
import { SeoFooter } from "@/components/seo/SeoFooter";

export const metadata = {
  title: "Order Food Online in Ghana",
  description:
    "Discover Ghanaian meals from local kitchens. Order for pickup or delivery, pay yourself, send a Pay for Me link, or ask the community to chip in.",
  alternates: { canonical: SITE_URL() },
};

async function loadHome(): Promise<HomeDto | null> {
  try {
    return await publicGet<HomeDto>("marketplace/home");
  } catch {
    return null;
  }
}

async function loadCommunityRequests(): Promise<CommunityRequestDto[]> {
  try {
    const result = await publicList<CommunityRequestDto>("community?page=1&limit=3");
    return (result?.items ?? []).filter((request) => request.status === "OPEN").slice(0, 3);
  } catch {
    return [];
  }
}

export default async function HomePage() {
  const [home, seo, communityRequests] = await Promise.all([
    loadHome(),
    getSeoIndex().catch(() => null),
    loadCommunityRequests(),
  ]);
  if (!home)
    return (
      <>
        <LoadFailed what="today's meals" />
        <Suspense fallback={null}>
          <SeoFooter />
        </Suspense>
      </>
    );

  const { availableNow, trending, popular, featured, featuredVendors, categories } = home;
  // When nothing is trending yet the API fills the trending slot with the curated picks, so featured would repeat it.
  const showFeatured = featured.items.length > 0 && trending.source === "ORDERS";
  const nothingYet =
    availableNow.length === 0 &&
    trending.items.length === 0 &&
    popular.items.length === 0 &&
    featuredVendors.length === 0;

  return (
    <>
      <Suspense fallback={null}>
        <BuyerHomeLanding />
      </Suspense>
      <div className="flex flex-col gap-10 md:gap-12">
        <HomeHero />

        <section
          aria-labelledby="food-your-way"
          className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5 md:gap-6 md:p-6"
        >
          <div className="flex flex-col gap-1">
            <h2
              id="food-your-way"
              className="text-[22px] leading-7 font-extrabold tracking-[-0.025em] text-navy sm:text-[26px]"
            >
              Find food your way
            </h2>
            <p className="max-w-2xl text-[14px] leading-[21px] text-ink-muted sm:text-[15px] sm:leading-[22px]">
              Pick a meal first. Then decide whether you&apos;ll pay yourself, use Pay for Me (Tua Ma Mi), or let the community lend a hand.
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <li>
              <Link
                href={"/explore" as Route}
                className="group flex h-full min-h-36 flex-col gap-4 rounded-xl border border-navy-100 bg-navy-50/70 p-4 transition-all hover:-translate-y-0.5 hover:border-navy-100 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span className="flex w-full items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-xl bg-surface text-navy shadow-card">
                    <ShoppingBag size={21} strokeWidth={1.8} aria-hidden />
                  </span>
                  <ArrowUpRight
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden
                    className="text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[15px] leading-5 font-bold text-navy">I&apos;ll pay</span>
                  <span className="text-[13px] leading-[18px] text-ink-muted">
                    Browse nearby meals and pay for your own order.
                  </span>
                </span>
              </Link>
            </li>
            <li>
              <Link
                href={"/explore" as Route}
                className="group flex h-full min-h-36 flex-col gap-4 rounded-xl border border-gold/30 bg-gold-100/50 p-4 transition-all hover:-translate-y-0.5 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span className="flex w-full items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-xl bg-surface text-navy shadow-card">
                    <Share2 size={21} strokeWidth={1.8} aria-hidden />
                  </span>
                  <ArrowUpRight
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden
                    className="text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[15px] leading-5 font-bold text-navy">Pay for Me</span>
                  <span className="text-[13px] leading-[18px] text-ink-muted">
                     Tua Ma Mi — share a payment link with someone who can cover it.
                  </span>
                </span>
              </Link>
            </li>
            <li>
              <Link
                href={"/explore" as Route}
                className="group flex h-full min-h-36 flex-col gap-4 rounded-xl border border-navy-100 bg-surface p-4 transition-all hover:-translate-y-0.5 hover:border-gold/50 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span className="flex w-full items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-xl bg-navy-50 text-navy">
                    <HandCoins size={21} strokeWidth={1.8} aria-hidden />
                  </span>
                  <ArrowUpRight
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden
                    className="text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[15px] leading-5 font-bold text-navy">
                    Ask the community
                  </span>
                  <span className="text-[13px] leading-[18px] text-ink-muted">
                    Post a meal request publicly for a kind person to cover.
                  </span>
                </span>
              </Link>
            </li>
            <li>
              <Link
                href={"/community" as Route}
                className="group flex h-full min-h-36 flex-col gap-4 rounded-xl border border-success/20 bg-success-50/70 p-4 transition-all hover:-translate-y-0.5 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span className="flex w-full items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-xl bg-surface text-success shadow-card">
                    <HeartHandshake size={21} strokeWidth={1.8} aria-hidden />
                  </span>
                  <ArrowUpRight
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden
                    className="text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[15px] leading-5 font-bold text-navy">
                    Help someone eat
                  </span>
                  <span className="text-[13px] leading-[18px] text-ink-muted">
                    Help someone eat: find an open community request and pay for their meal.
                  </span>
                </span>
              </Link>
            </li>
          </ul>
        </section>

        {categories.length > 0 ? (
          <section
            aria-labelledby="categories"
            className="flex flex-col gap-5 rounded-2xl bg-navy-50 p-4 sm:p-5 md:gap-6 md:p-6"
          >
            <SectionHeader
              id="categories"
              title="Find your kind of delicious"
              subtitle="Rice dishes, fast food, and more from local kitchens."
            />
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {categories.map((category, index) => (
                <li key={category.id}>
                  <Link
                    href={seoPaths.category(category.slug) as Route}
                    className="group/category relative flex aspect-[1.25] min-h-28 flex-col justify-end overflow-hidden rounded-xl border border-navy/10 bg-brand-navy text-white shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                  >
                    {category.imageUrl ? (
                      <Image
                        src={category.imageUrl}
                        alt=""
                        fill
                        sizes="(min-width: 1024px) 16vw, (min-width: 640px) 33vw, 50vw"
                        unoptimized
                        className="object-cover transition-transform duration-300 group-hover/category:scale-105"
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="absolute inset-0 grid place-items-center bg-gradient-to-br from-brand-navy-mid to-brand-navy-deep text-gold"
                      >
                        <UtensilsCrossed size={index % 2 === 0 ? 34 : 28} strokeWidth={1.5} />
                      </span>
                    )}
                    <span className="absolute inset-0 bg-gradient-to-t from-navy-900/95 via-navy-900/25 to-transparent" />
                    <span className="relative z-10 flex items-end justify-between gap-2 p-3">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="line-clamp-1 text-[14px] leading-5 font-bold text-white">
                          {category.name}
                        </span>
                        {category.mealCount > 0 ? (
                          <span className="text-[12px] leading-4 text-white/75">
                            {category.mealCount} {category.mealCount === 1 ? "meal" : "meals"}
                          </span>
                        ) : null}
                      </span>
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors group-hover/category:bg-gold group-hover/category:text-brand-navy-deep">
                        <ArrowUpRight size={17} strokeWidth={2} aria-hidden />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section
          aria-labelledby="help-someone"
          className="flex flex-col gap-4 rounded-2xl border border-success/20 bg-gradient-to-br from-success-50/80 via-surface to-gold-100/40 p-4 shadow-card sm:p-5"
        >
          <SectionHeader
            id="help-someone"
            title="Help someone get a meal"
            subtitle="Browse open requests and choose whether you’d like to help."
            seeAllHref={"/community" as Route}
          />
          {communityRequests.length > 0 ? (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {communityRequests.map((request) => (
                <li key={request.id}>
                  <RequestCard request={request} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-success/15 bg-white/80 p-4 text-[14px] leading-5 text-ink-muted">
              There are no open requests right now. Visit Community to check again later.
            </p>
          )}
        </section>

        {nothingYet ? (
          <p className="rounded-xl border border-line bg-white p-5 text-[15px] leading-[22px] text-ink-muted">
            No vendors are taking orders right now. Please check back soon.
          </p>
        ) : null}

        {seo?.places.some((place) => place.vendorCount > 0) ? (
          <section aria-labelledby="places" className="pwa-hide-standalone flex flex-col gap-4">
            <SectionHeader
              id="places"
              title="Find food by place"
              subtitle="Browse real vendors listed in these towns and neighbourhoods."
            />
            <ul className="flex flex-wrap gap-3">
              {[
                ...new Set(
                  seo.places.filter((place) => place.vendorCount > 0).map((place) => place.town),
                ),
              ]
                .slice(0, 12)
                .map((town) => (
                  <li key={town}>
                    <Link
                      href={seoPaths.town(town) as Route}
                      className="rounded-full border border-line bg-white px-4 py-2 text-[14px] font-semibold text-navy underline"
                    >
                      Food in {town}
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ) : null}

        {availableNow.length > 0 ? (
          <section
            aria-labelledby="available-now"
            className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5 md:gap-6 md:p-6"
          >
            <SectionHeader
              id="available-now"
              title="Available now"
              subtitle="Meals from vendors ready to take orders."
              seeAllHref={"/explore?availableOnly=true" as Route}
            />
            <MealGrid meals={availableNow.slice(0, 8)} priorityCount={2} />
          </section>
        ) : null}

        <section
          aria-labelledby="how-it-works"
          className="grid gap-4 rounded-2xl border border-line bg-white p-5 md:grid-cols-3"
        >
          <div>
            <h2 id="how-it-works" className="font-bold text-navy">
              Choose a meal
            </h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Browse live menus and check the vendor, price, and current ordering state.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-navy">Choose how to pay</h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Pay yourself, share a Pay for Me link with someone who may pay, or voluntarily chip in
              on a community request.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-navy">Pick up or get delivery</h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Choose pickup or delivery when the vendor offers it for your order and location.
            </p>
          </div>
        </section>
        <div className="pwa-hide-standalone">
          <FaqSection
            items={[
              {
                question: "Can I order food online for delivery or pickup?",
                answer:
                  "Yes. Choose from the options each vendor offers. Check its location and service area before confirming.",
              },
              {
                question: "Can someone else pay for my meal?",
                answer:
                  "Pay for Me lets you share a payment link with someone who may choose to pay. Community contributions are voluntary.",
              },
            ]}
          />
        </div>
        {home && (
          <JsonLd
            value={{
              "@context": "https://schema.org",
              "@type": "ItemList",
              itemListElement: availableNow.slice(0, 8).map((meal, index) => ({
                "@type": "ListItem",
                position: index + 1,
                name: meal.name,
                url: `${SITE_URL()}/meals/${meal.id}`,
              })),
            }}
          />
        )}

        {trending.items.length > 0 ? (
          <section aria-labelledby="trending" className="flex flex-col gap-5">
            <SectionHeader id="trending" title={trending.label} />
            <MealRow meals={trending.items} label={`${trending.label}: meals`} />
          </section>
        ) : null}

        {popular.items.length > 0 ? (
          <section
            aria-labelledby="popular"
            className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5 md:gap-6 md:p-6"
          >
            <SectionHeader id="popular" title={popular.label} />
            <MealRow meals={popular.items} label={`${popular.label}: meals`} />
          </section>
        ) : null}

        {showFeatured ? (
          <section
            aria-labelledby="featured"
            className="flex flex-col gap-5 rounded-2xl border border-gold/30 bg-gold-100/60 p-4 sm:p-5 md:gap-6 md:p-6"
          >
            <SectionHeader id="featured" title={featured.label} />
            <MealRow meals={featured.items} label={`${featured.label}: meals`} />
          </section>
        ) : null}

        {featuredVendors.length > 0 ? (
          <section
            aria-labelledby="featured-vendors"
            className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5 md:gap-6 md:p-6"
          >
            <SectionHeader
              id="featured-vendors"
              title="Meet the makers"
              subtitle="Get to know the local kitchens behind the meals."
              seeAllHref={"/vendors" as Route}
            />
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {featuredVendors.map((vendor) => (
                <li key={vendor.id}>
                  <VendorCard vendor={vendor} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <SellBanner />
      </div>
      <Suspense fallback={null}>
        <SeoFooter />
      </Suspense>
    </>
  );
}
