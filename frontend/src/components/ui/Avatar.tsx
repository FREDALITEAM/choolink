"use client";

import { useState } from "react";
import Image from "next/image";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const avatarVariants = cva(
  "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy-100 font-bold text-navy select-none",
  {
    variants: {
      size: {
        sm: "size-8 text-xs",
        md: "size-10 text-sm",
        lg: "size-14 text-lg",
        xl: "size-20 text-2xl",
      },
    },
    defaultVariants: { size: "md" },
  },
);

type Props = VariantProps<typeof avatarVariants> & {
  name: string;
  src?: string | null;
  className?: string;
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "")
  ).toUpperCase();
}

/** The photo when there is one, otherwise the initials. The API already serves a small WebP, so it is not re-processed. */
export function Avatar({ name, src, size, className }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <span role="img" aria-label={name} className={cn(avatarVariants({ size }), className)}>
      {src && failedSrc !== src ? (
        <Image
          src={src}
          alt=""
          fill
          sizes="80px"
          unoptimized
          className="object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span aria-hidden>{initials(name)}</span>
      )}
    </span>
  );
}
