import Link from "next/link";
import type { Route } from "next";
import { getSeoIndex, seoPaths } from "@/lib/seo/site";
import { categoriesFromApi } from "@/features/seo/public";

export async function SeoFooter() {
  const [index, categories] = await Promise.all([
    getSeoIndex().catch(() => null),
    categoriesFromApi(),
  ]);
  const towns = [...new Set(
    (index?.places ?? []).filter((place) => place.vendorCount > 0).map((place) => place.town),
  )];
  return (
    <footer className="mt-10 border-t border-line bg-white">
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div className="flex flex-col gap-2">
          <h2 className="font-bold text-navy">Order food online</h2>
          <Link className="text-[14px] text-ink-muted underline" href="/order-food-online">Order food online</Link>
          <Link className="text-[14px] text-ink-muted underline" href="/food-delivery">Food delivery</Link>
          <Link className="text-[14px] text-ink-muted underline" href="/pickup">Pickup</Link>
          <Link className="text-[14px] text-ink-muted underline" href="/pay-for-me">Pay for Me</Link>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="font-bold text-navy">Food categories</h2>
          {categories.filter((category) => category.mealCount > 0).slice(0, 6).map((category) => (
            <Link key={category.slug} className="text-[14px] text-ink-muted underline" href={seoPaths.category(category.slug) as Route}>
              {category.name}
            </Link>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="font-bold text-navy">Places</h2>
          {towns.slice(0, 6).map((town) => (
            <Link key={town} className="text-[14px] text-ink-muted underline" href={seoPaths.town(town) as Route}>
              Food in {town}
            </Link>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="font-bold text-navy">About ChooLink</h2>
          <Link className="text-[14px] text-ink-muted underline" href="/about">About</Link>
          <Link className="text-[14px] text-ink-muted underline" href="/sell-on-choolink">Sell on ChooLink</Link>
          <Link className="text-[14px] text-ink-muted underline" href="/vendor-refund-policy">Vendor refund policy</Link>
        </div>
      </div>
    </footer>
  );
}
