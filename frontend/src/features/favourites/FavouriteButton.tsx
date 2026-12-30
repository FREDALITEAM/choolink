"use client";

import { Heart } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";
import { useFavourite } from "./hooks";

export function FavouriteButton({
  kind,
  id,
  className,
}: {
  kind: "meal" | "vendor";
  id: string;
  className?: string;
}) {
  const favourite = useFavourite(kind, id);
  if (!favourite.visible) return null;

  return (
    <IconButton
      label={favourite.saved ? "Remove from saved" : "Save"}
      aria-pressed={favourite.saved}
      disabled={favourite.pending}
      onClick={favourite.toggle}
      variant="outline"
      round
      className={cn(
        "relative z-20 size-10 border-line/70 bg-surface/95 text-navy shadow-card hover:bg-surface",
        favourite.saved && "text-danger",
        className,
      )}
    >
      <Heart
        size={19}
        strokeWidth={1.9}
        fill={favourite.saved ? "currentColor" : "none"}
        aria-hidden
      />
    </IconButton>
  );
}
