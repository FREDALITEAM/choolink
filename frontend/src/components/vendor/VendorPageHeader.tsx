"use client";

import { useId, type ReactNode } from "react";
import { Sparkles } from "lucide-react";

type Props = {
  title: string;
  description: string;
  action?: ReactNode;
};

export function VendorPageHeader({ title, description, action }: Props) {
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="relative isolate overflow-hidden rounded-2xl bg-navy text-white shadow-raised md:rounded-3xl"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-24 size-64 rounded-full border border-white/10"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-8 -top-16 size-48 rounded-full border border-gold/25"
      />
      <div className="relative flex flex-col gap-4 p-5 sm:p-6 md:flex-row md:items-center md:justify-between md:gap-6 md:p-7">
        <div className="flex max-w-2xl flex-col items-start gap-2">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            <Sparkles size={13} strokeWidth={2} aria-hidden />
            Your business
          </p>
          <div className="flex flex-col gap-1">
            <h1
              id={headingId}
              className="text-[26px] leading-[1.1] font-extrabold tracking-[-0.03em] text-white sm:text-[30px] md:text-[34px]"
            >
              {title}
            </h1>
            <p className="max-w-xl text-[13px] leading-5 text-white/75 sm:text-[14px]">
              {description}
            </p>
          </div>
        </div>
        {action ? <div className="relative shrink-0">{action}</div> : null}
      </div>
    </section>
  );
}
