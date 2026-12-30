"use client";

import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { ArrowRight, HeartHandshake } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SearchForm } from "@/components/customer/SearchForm";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";

const PAY_FOR_ME_PHRASES = ["Tua ma mi", "Yɛ mi Choo"] as const;

const STORIES = [
  {
    image: "/images/home/home-meal.webp",
    position: "55% 48%",
    label: "MADE CLOSE TO HOME",
    headline: "Find your kind of delicious food.",
    body: "From jollof rice to local favourites, discover a meal made for you.",
  },
  {
    image: "/images/home/pay-for-me-campus.webp",
    position: "72% 50%",
    label: "PAY FOR ME",
    headline: PAY_FOR_ME_PHRASES[0],
    body: "Pick your meal, share one Pay for Me link, and let someone cover it.",
  },
  {
    image: "/images/home/delivery-handoff.webp",
    position: "73% 50%",
    label: "DELIVERY MADE WELCOMING",
    headline: "Good food, brought with a smile.",
    body: "Choose a nearby kitchen and get your meal delivered to you.",
  },
] as const;

/** Photo-led home introduction with touch-to-pause story rotation. */
export function HomeHero() {
  const [heroState, setHeroState] = useState({ step: 0, payPhraseIndex: 0 });
  const [loadedImage, setLoadedImage] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touchHeld, setTouchHeld] = useState(false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { step, payPhraseIndex } = heroState;
  const story = STORIES[step];
  const rotationPaused = hovered || focused || touchHeld;
  const headline = step === 1 ? PAY_FOR_ME_PHRASES[payPhraseIndex] : story.headline;

  useEffect(() => {
    if (reducedMotion || rotationPaused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setHeroState((current) => {
          const nextStep = (current.step + 1) % STORIES.length;
          return {
            step: nextStep,
            payPhraseIndex: nextStep === 1 ? 0 : current.payPhraseIndex,
          };
        });
      }
    }, 6200);
    return () => window.clearInterval(timer);
  }, [reducedMotion, rotationPaused]);

  useEffect(() => {
    if (step !== 1 || reducedMotion || rotationPaused) return;
    const timer = window.setTimeout(() => {
      setHeroState((current) =>
        current.step === 1 ? { ...current, payPhraseIndex: 1 } : current,
      );
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [step, reducedMotion, rotationPaused]);

  return (
    <section
      aria-labelledby="home-title"
      aria-roledescription="carousel"
      aria-label="ChooLink food and delivery stories"
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch") {
          setTouchHeld(false);
          setFocused(false);
        } else {
          setHovered(false);
        }
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") setTouchHeld(true);
      }}
      onPointerUp={(event) => {
        if (event.pointerType === "touch") {
          setTouchHeld(false);
          setFocused(false);
        }
      }}
      onPointerCancel={(event) => {
        if (event.pointerType === "touch") {
          setTouchHeld(false);
          setFocused(false);
        }
      }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget))
          setFocused(false);
      }}
      className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid text-white shadow-raised sm:rounded-3xl"
    >
      <div aria-hidden className="absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid" />
        <div className="animate-hero-float pointer-events-none absolute -top-24 -right-20 size-80 rounded-full bg-gold/20 blur-[80px] motion-reduce:animate-none" />
        <div className="animate-hero-float pointer-events-none absolute -bottom-32 left-1/4 size-96 rounded-full bg-info/25 blur-[90px] motion-reduce:animate-none" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-navy-deep via-brand-navy/80 to-brand-navy/20 md:bg-gradient-to-r md:from-brand-navy-deep/95 md:via-brand-navy/80 md:to-brand-navy/20" />
        <Image
          key={story.image}
          src={story.image}
          alt=""
          fill
          priority={step === 0}
          loading={step === 0 ? undefined : "lazy"}
          sizes="(max-width: 767px) 100vw, 1200px"
          style={{ objectPosition: story.position }}
          onLoad={() => setLoadedImage(story.image)}
          className={`object-cover transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${loadedImage === story.image ? "scale-100 opacity-100" : "scale-[1.02] opacity-0"}`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-navy-deep/95 via-brand-navy/70 to-brand-navy/15 md:bg-gradient-to-r md:from-brand-navy-deep/95 md:via-brand-navy/75 md:to-brand-navy/10" />
        <div className="animate-hero-float pointer-events-none absolute top-1/3 right-[12%] size-40 rounded-full border border-white/10 motion-reduce:animate-none" />
        <div className="animate-hero-float pointer-events-none absolute top-[38%] right-[15%] size-28 rounded-full border border-gold/20 motion-reduce:animate-none" />
      </div>

      <div className="relative z-10 flex min-h-[510px] flex-col justify-end gap-4 px-4 py-5 sm:min-h-[540px] sm:gap-5 sm:px-8 sm:py-8 md:min-h-[500px] md:max-w-[72%] md:px-10 lg:min-h-[530px] lg:px-12">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-brand-navy/55 px-3 py-1.5 text-[11px] leading-4 font-bold tracking-[0.1em] text-gold uppercase backdrop-blur-sm">
            ChooLink
          </span>
          <span className="text-[12px] leading-4 font-medium text-white/80">
            Meals, people, and little acts of care
          </span>
        </div>

        <div className="flex max-w-xl flex-col gap-2">
          <h1
            id="home-title"
            className="text-[32px] leading-[1.04] font-extrabold tracking-[-0.04em] text-white sm:text-[40px] md:text-[42px] lg:text-[48px]"
          >
            Order food closer to you, made easy.
          </h1>
          <div
            key={`${story.label}-${step === 1 ? payPhraseIndex : "story"}`}
            className="animate-home-copy min-h-[68px] motion-reduce:animate-none"
          >
            <p className="text-[15px] leading-5 font-bold text-gold sm:text-[16px]">
              {headline}
            </p>
            <p className="mt-1 max-w-lg text-[13px] leading-[18px] text-white/85 sm:text-[14px] sm:leading-5">
              {story.body}
            </p>
          </div>
        </div>

        <SearchForm className="relative w-full max-w-xl" label="Search from the home page" />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button asChild size="lg" className="min-w-40">
            <Link href={"/explore" as Route}>
              Find food
              <ArrowRight size={18} strokeWidth={2} aria-hidden />
            </Link>
          </Button>
          <Link
            href={"/community" as Route}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-[14px] leading-5 font-semibold text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <HeartHandshake size={18} strokeWidth={1.9} aria-hidden /> Help someone eat
          </Link>
        </div>

        <div className="flex w-full items-center border-t border-white/20 pt-2">
          <div role="group" aria-label="Choose a ChooLink story" className="flex min-w-0 items-center">
            {STORIES.map((item, index) => (
              <button
                key={item.label}
                type="button"
                aria-label={`Show story ${index + 1}: ${item.headline}`}
                aria-pressed={step === index}
                onClick={() =>
                  setHeroState((current) => ({
                    step: index,
                    payPhraseIndex: index === 1 ? 0 : current.payPhraseIndex,
                  }))
                }
                className="grid size-9 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span
                  aria-hidden
                  className={`size-2 rounded-full transition-transform duration-200 ${step === index ? "scale-x-[3] bg-gold" : "bg-white/55"}`}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
