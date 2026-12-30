"use client";

import Image from "next/image";
import { useId, type ReactNode } from "react";
import { Sparkles, Store } from "lucide-react";
import { useVendor } from "@/features/vendor/VendorContext";
import { useMyVendor } from "@/features/vendor/hooks";

type Props = {
  title: string;
  description: string;
  action?: ReactNode;
};

/** Vendor header decorated with the store's real cover/logo photo behind a readable navy scrim. */
export function VendorPageHeader({ title, description, action }: Props) {
  const headingId = useId();
  const { active } = useVendor();
  const vendor = useMyVendor(active.id);
  const coverUrl = vendor.data?.coverUrl ?? null;
  const logoUrl = vendor.data?.logoUrl ?? null;
  const backdrop = coverUrl ?? logoUrl;

  return (
    <section
      aria-labelledby={headingId}
      className="relative isolate overflow-hidden rounded-2xl bg-brand-navy text-white shadow-raised md:rounded-3xl"
    >
      {backdrop ? (
        <Image
          src={backdrop}
          alt=""
          fill
          sizes="(max-width: 768px) 100vw, 1200px"
          unoptimized
          className={coverUrl ? "object-cover" : "scale-110 object-cover opacity-55 blur-md"}
        />
      ) : null}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-brand-navy-deep/85 via-brand-navy/65 to-brand-navy/40"
      />
      <div
        aria-hidden
        className="animate-hero-float-slow pointer-events-none absolute -top-24 -right-16 size-64 rounded-full border border-white/10"
      />
      <div
        aria-hidden
        className="animate-hero-float pointer-events-none absolute -top-16 -right-8 size-48 rounded-full border border-gold/25"
      />
      <div className="relative flex flex-col gap-3.5 p-4 sm:p-6 md:flex-row md:items-center md:justify-between md:gap-6 md:p-7">
        <div className="flex max-w-2xl items-start gap-3 sm:items-center sm:gap-4">
          <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/25 bg-white/10 text-gold shadow-card backdrop-blur-sm sm:size-13">
            {logoUrl ? (
              <Image src={logoUrl} alt="" fill unoptimized sizes="52px" className="object-cover" />
            ) : (
              <Store size={20} strokeWidth={1.85} aria-hidden />
            )}
          </span>
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <p className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[10px] leading-4 font-bold tracking-[0.12em] text-gold uppercase backdrop-blur-sm sm:px-3 sm:py-1 sm:text-[11px]">
              <Sparkles size={12} strokeWidth={2} aria-hidden />
              {active.name}
            </p>
            <div className="flex flex-col gap-0.5">
              <h1
                id={headingId}
                className="text-[22px] leading-[1.12] font-extrabold tracking-[-0.03em] text-white sm:text-[28px] md:text-[32px]"
              >
                {title}
              </h1>
              <p className="max-w-xl text-[13px] leading-[18px] text-white/80 sm:text-[14px] sm:leading-5">
                {description}
              </p>
            </div>
          </div>
        </div>
        {action ? <div className="relative shrink-0">{action}</div> : null}
      </div>
    </section>
  );
}
