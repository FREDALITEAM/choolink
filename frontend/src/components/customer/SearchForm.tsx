"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Search } from "lucide-react";

/** The search field: submitting goes to /explore?q=. */
export function SearchForm({
  className,
  label = "Search ChooLink",
}: {
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [query, setQuery] = useState("");

  return (
    <form
      role="search"
      aria-label={label}
      action="/explore"
      onSubmit={(event) => {
        event.preventDefault();
        const q = query.trim();
        router.push((q ? `/explore?q=${encodeURIComponent(q)}` : "/explore") as Route);
      }}
      className={className ?? "relative w-full max-w-md"}
    >
      <label htmlFor={`search-${id}`} className="sr-only">
        Search meals and vendors
      </label>
      <Search
        size={20}
        strokeWidth={1.75}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
      />
      <input
        id={`search-${id}`}
        type="search"
        name="q"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search meals and vendors"
        autoComplete="off"
        className="h-11 w-full rounded-lg border border-line bg-white pr-3 pl-10 text-[15px] text-ink placeholder:text-ink-muted focus-visible:border-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:outline-none"
      />
    </form>
  );
}
