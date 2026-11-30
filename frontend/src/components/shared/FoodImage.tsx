"use client";

import { useState } from "react";
import Image from "next/image";
import { UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  src: string | null | undefined;
  /** Empty for decorative use (the card's name already describes it). */
  alt?: string;
  sizes: string;
  className?: string;
  priority?: boolean;
};

/**
 * A food photo that fills its parent, or a navy-50 tile with a bowl icon when there is none. The backend already serves
 * resized WebP (`cardUrl` for grids, `url` for detail), so the image optimiser is skipped.
 */
export function FoodImage({ src, alt = "", sizes, className, priority }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <div
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        className={cn(
          "flex size-full items-center justify-center bg-navy-50 text-navy/40",
          className,
        )}
      >
        <UtensilsCrossed size={32} strokeWidth={1.75} aria-hidden />
      </div>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      unoptimized
      priority={priority}
      className={cn("bg-navy-50 object-cover", className)}
      onError={() => setFailedSrc(src)}
    />
  );
}
