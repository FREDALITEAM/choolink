import type { Metadata } from "next";
import Link from "next/link";
import { MealGrid } from "@/components/customer/MealCards";
import { SearchForm } from "@/components/customer/SearchForm";
import { publicList } from "@/lib/marketplace/server";
import type { CardDto } from "@/lib/api/types/marketplace";

type Props = { searchParams: Promise<{ q?: string }> };

export const instant = false;

export const metadata: Metadata = {
  title: "Search meals",
  robots: { index: false, follow: true },
};

export default async function SearchPage({ searchParams }: Props) {
  const { q = "" } = await searchParams;
  const query = q.trim().slice(0, 100);
  let meals: CardDto[] = [];
  if (query) {
    try {
      meals = (await publicList<CardDto>(
        `marketplace/meals?q=${encodeURIComponent(query)}&limit=24`,
      ))?.items ?? [];
    } catch {
      meals = [];
    }
  }
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-[30px] font-extrabold text-navy">Search ChooLink meals</h1>
        <SearchForm label="Search meals and vendors" />
      </header>
      {query ? (
        meals.length ? (
          <>
            <p className="text-[15px] text-ink-muted">Results for “{query}”</p>
            <MealGrid meals={meals} />
          </>
        ) : (
          <p className="rounded-xl border border-line bg-white p-5 text-ink-muted">
            No live meals matched that search. Try another dish or <Link className="underline" href="/food-near-me">browse food by place</Link>.
          </p>
        )
      ) : (
        <p className="text-ink-muted">
          Search dishes and vendors, or browse <Link className="underline" href="/order-food-online">food online</Link>.
        </p>
      )}
    </main>
  );
}
