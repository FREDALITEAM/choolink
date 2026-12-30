import Link from "next/link";
import type { ReactNode } from "react";
import { Check, Heart, MapPin, Sparkles, UtensilsCrossed } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

type Props = {
  eyebrow: string;
  title: ReactNode;
  description: string;
  firstHighlight: string;
  secondHighlight: string;
  footer: string;
};

export function AuthStoryPanel({
  eyebrow,
  title,
  description,
  firstHighlight,
  secondHighlight,
  footer,
}: Props) {
  return (
    <section
      aria-label="About ChooLink"
      className="relative isolate flex min-h-[390px] flex-col overflow-hidden bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid px-6 py-7 text-white sm:px-10 sm:py-9 md:min-h-dvh md:px-12 md:py-10 lg:px-16"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 -right-36 size-[26rem] rounded-full border border-white/10"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-16 -right-20 size-[19rem] rounded-full border border-gold/25"
      />
      <div className="relative z-10 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <Logo tone="white" />
        </Link>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] leading-4 font-semibold text-white/85">
          <MapPin size={13} strokeWidth={2} aria-hidden />
          Made for local kitchens
        </span>
      </div>

      <div className="relative z-10 flex flex-1 flex-col justify-center gap-7 py-9 md:py-14">
        <div className="flex max-w-xl flex-col items-start gap-5">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
            <Sparkles size={14} strokeWidth={2} aria-hidden />
            {eyebrow}
          </span>
          <div className="flex flex-col gap-4">
            <h1 className="max-w-xl text-[36px] leading-[1.08] font-extrabold tracking-[-0.04em] text-white sm:text-[44px] md:text-[48px] lg:text-[56px]">
              {title}
            </h1>
            <p className="max-w-lg text-[15px] leading-6 text-white/75 sm:text-[16px]">
              {description}
            </p>
          </div>
        </div>

        <div className="grid max-w-lg gap-3 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold text-navy">
              <UtensilsCrossed size={19} strokeWidth={1.9} aria-hidden />
            </span>
            <span className="flex flex-col">
              <span className="text-[13px] leading-[18px] font-bold text-white">
                {firstHighlight}
              </span>
              <span className="text-[12px] leading-4 text-white/65">Made fresh nearby</span>
            </span>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-gold">
              <Heart size={19} strokeWidth={1.9} aria-hidden />
            </span>
            <span className="flex flex-col">
              <span className="text-[13px] leading-[18px] font-bold text-white">
                {secondHighlight}
              </span>
              <span className="text-[12px] leading-4 text-white/65">One order at a time</span>
            </span>
          </div>
        </div>
      </div>

      <div className="relative z-10 hidden items-center gap-2 border-t border-white/15 pt-5 text-[12px] leading-4 font-medium text-white/60 md:flex">
        <Check size={15} strokeWidth={2} className="text-gold" aria-hidden />
        {footer}
      </div>

      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-28 -left-20 size-72 rounded-full bg-gold/10 blur-3xl"
      />
    </section>
  );
}
