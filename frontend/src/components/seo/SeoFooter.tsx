import Link from "next/link";
import type { Route } from "next";
import { getSeoIndex, seoPaths } from "@/lib/seo/site";
import { categoriesFromApi } from "@/features/seo/public";
import { Logo } from "@/components/ui/Logo";

const linkClass =
  "w-fit rounded-md text-[13px] leading-5 text-white/70 transition-colors hover:text-gold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none";
const chipClass =
  "rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[12px] leading-4 text-white/75 transition-colors hover:border-gold/40 hover:bg-gold/10 hover:text-gold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none";

export async function SeoFooter() {
  const [index, categories] = await Promise.all([
    getSeoIndex().catch(() => null),
    categoriesFromApi(),
  ]);
  const towns = [
    ...new Set(
      (index?.places ?? []).filter((place) => place.vendorCount > 0).map((place) => place.town),
    ),
  ];
  const activeCategories = categories.filter((category) => category.mealCount > 0).slice(0, 6);
  return (
    <footer className="mt-10 overflow-hidden bg-navy-900 text-white">
      <div className="border-b border-white/10 bg-gradient-to-r from-navy-900 via-navy to-navy-700">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Logo tone="white" />
            <span className="hidden h-8 w-px bg-white/15 sm:block" aria-hidden />
            <p className="text-[13px] leading-5 text-white/65">Good food, good people.</p>
          </div>
          <Link
            href="/sell-on-choolink"
            className="inline-flex min-h-10 w-fit items-center rounded-full bg-gold px-4 text-[13px] font-bold text-navy transition-colors hover:bg-gold-600 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            Become a vendor
          </Link>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-6 gap-y-7 px-4 py-7 sm:px-6 md:grid-cols-4 md:gap-8 lg:px-8">
        <section className="flex flex-col items-start gap-2">
          <h2 className="mb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            Explore
          </h2>
          <Link className={linkClass} href="/order-food-online">Order food online</Link>
          <Link className={linkClass} href="/food-delivery">Food delivery</Link>
          <Link className={linkClass} href="/pickup">Pickup</Link>
          <Link className={linkClass} href="/pay-for-me">Pay for Me</Link>
        </section>

        <section className="flex flex-col items-start gap-2">
          <h2 className="mb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            Food categories
          </h2>
          <div className="flex flex-wrap gap-2">
            {activeCategories.map((category) => (
              <Link
                key={category.slug}
                className={chipClass}
                href={seoPaths.category(category.slug) as Route}
              >
                {category.name}
              </Link>
            ))}
          </div>
        </section>

        <section className="flex flex-col items-start gap-2">
          <h2 className="mb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            Find food near you
          </h2>
          <div className="flex flex-wrap gap-2">
            {towns.slice(0, 6).map((town) => (
              <Link key={town} className={chipClass} href={seoPaths.town(town) as Route}>
                {town}
              </Link>
            ))}
          </div>
        </section>

        <section className="flex flex-col items-start gap-2">
          <h2 className="mb-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            About
          </h2>
          <Link className={linkClass} href="/about">About ChooLink</Link>
          <Link className={linkClass} href="/sell-on-choolink">Sell on ChooLink</Link>
          <Link className={linkClass} href="/vendor-refund-policy">Vendor refund policy</Link>
        </section>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 text-[11px] leading-4 text-white/45 sm:px-6 lg:px-8">
          <span>ChooLink · Good food, good people.</span>
          <span>Made for Ghana</span>
        </div>
      </div>
    </footer>
  );
}
