import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs leading-4 font-semibold tracking-[0.02em] uppercase whitespace-nowrap",
  {
    variants: {
      tone: {
        success: "bg-success-50 text-success",
        warning: "bg-warning-50 text-warning",
        danger: "bg-danger-50 text-danger",
        info: "bg-info-50 text-info",
        neutral: "bg-navy-100 text-navy",
        gold: "bg-gold-100 text-navy",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

type Props = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ tone, className, ...props }: Props) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
