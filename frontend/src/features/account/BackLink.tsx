import Link from "next/link";
import type { Route } from "next";

export function BackLink() {
  return (
    <Link
      href={"/account" as Route}
      className="w-fit rounded-sm text-[15px] font-semibold text-navy hover:underline focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
    >
      ← Account
    </Link>
  );
}
