"use client";

import { useState } from "react";
import { FoodImage } from "@/components/shared/FoodImage";
import type { ImageDto } from "@/lib/api/types/marketplace";

type Props = { images: readonly ImageDto[]; name: string; priority?: boolean };

/** Swipeable photos (scroll snap) with a counter. A meal with no photo shows the bowl tile. */
export function PhotoCarousel({ images, name, priority }: Props) {
  const [index, setIndex] = useState(0);

  if (images.length === 0) {
    return (
      <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-navy-50">
        <FoodImage src={null} alt={`${name}: no photo yet`} sizes="100vw" />
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        role="region"
        aria-label={`${name} photos`}
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto rounded-xl focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none [&::-webkit-scrollbar]:hidden"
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
        <p
          aria-hidden
          className="absolute right-3 bottom-3 rounded-full bg-navy-900/70 px-2.5 py-0.5 text-[12px] leading-4 font-semibold text-white tabular-nums"
        >
          {index + 1} / {images.length}
        </p>
      ) : null}
    </div>
  );
}
