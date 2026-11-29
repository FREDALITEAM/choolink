import Link from "next/link";
import type { Route } from "next";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** Id of the heading, so the section can point `aria-labelledby` at it. */
  id?: string;
  title: string;
  /** A supporting line, for example the honest source of a ranking. */
  subtitle?: string;
  seeAllHref?: Route;
  className?: string;
};

export function SectionHeader({ id, title, subtitle, seeAllHref, className }: Props) {
  return (
    <div className={cn("flex items-end justify-between gap-4", className)}>
      <div className="flex flex-col">
        <h2
          id={id}
          className="text-[18px] leading-6 font-bold text-navy md:text-[20px] md:leading-[26px]"
        >
          {title}
        </h2>
        {subtitle ? (
          <p className="text-[13px] leading-[18px] font-medium text-ink-muted">{subtitle}</p>
        ) : null}
      </div>
      {seeAllHref ? (
        <Link
          href={seeAllHref}
          className="inline-flex min-h-11 items-center gap-0.5 rounded-lg px-1 text-[15px] font-semibold text-navy hover:underline focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          See all
          <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
