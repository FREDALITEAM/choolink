import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** An inline link in running text: navy, underlined, with a focus ring. */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "rounded-sm font-semibold text-navy underline underline-offset-4 hover:text-navy-700 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}
