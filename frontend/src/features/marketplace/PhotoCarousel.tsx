"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { FoodImage } from "@/components/shared/FoodImage";
import type { ImageDto } from "@/lib/api/types/marketplace";
import { cn } from "@/lib/utils";

type Props = { images: readonly ImageDto[]; name: string; priority?: boolean };

/** Swipeable photos (scroll snap) with pagination dots and desktop arrows. A meal with no photo shows the bowl tile. */
export function PhotoCarousel({ images, name, priority }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  if (images.length === 0) {
    return (
      <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-navy-50">
        <FoodImage src={null} alt={`${name}: no photo yet`} sizes="100vw" />
      </div>
    );
  }

  function goTo(next: number) {
    const el = scroller.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(images.length - 1, next));
    el.scrollTo({ left: clamped * el.clientWidth, behavior: "smooth" });
  }

  return (
    <div className="group/carousel relative">
      <div
        ref={scroller}
        role="region"
        aria-label={`${name} photos`}
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="flex snap-x snap-mandatory touch-pan-x overscroll-x-contain [scrollbar-width:none] overflow-x-auto rounded-xl focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none [&::-webkit-scrollbar]:hidden"
      >
        {images.map((image, i) => (
          <div key={image.id} className="relative aspect-[16/10] w-full shrink-0 snap-center">
            <FoodImage
              src={image.url ?? image.cardUrl}
              alt={images.length > 1 ? `${name}, photo ${i + 1} of ${images.length}` : name}
              sizes="(min-width: 768px) 448px, 100vw"
              priority={priority && i === 0}
            />
          </div>
        ))}
      </div>
      {images.length > 1 ? (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            disabled={index === 0}
            onClick={() => goTo(index - 1)}
            className="absolute top-1/2 left-2.5 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-brand-navy-deep/75 text-white opacity-0 shadow-card backdrop-blur-sm transition-opacity group-hover/carousel:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:hidden md:grid"
          >
            <ChevronLeft size={18} strokeWidth={2.25} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            disabled={index === images.length - 1}
            onClick={() => goTo(index + 1)}
            className="absolute top-1/2 right-2.5 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-brand-navy-deep/75 text-white opacity-0 shadow-card backdrop-blur-sm transition-opacity group-hover/carousel:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none disabled:hidden md:grid"
          >
            <ChevronRight size={18} strokeWidth={2.25} aria-hidden />
          </button>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-3 flex items-center justify-center gap-1.5"
          >
            {images.map((image, i) => (
              <span
                key={image.id}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200",
                  i === index ? "w-5 bg-gold shadow-card" : "w-1.5 bg-white/65",
                )}
              />
            ))}
          </div>
          <p
            aria-hidden
            className="absolute right-3 bottom-2.5 rounded-full bg-brand-navy-deep/75 px-2.5 py-0.5 text-[12px] leading-4 font-semibold text-white tabular-nums backdrop-blur-sm"
          >
            {index + 1} / {images.length}
          </p>
        </>
      ) : null}
    </div>
  );
}
