import type { ButtonHTMLAttributes, Ref } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const iconButtonVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-90 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        ghost: "text-navy hover:bg-navy-100",
        outline: "border border-line bg-surface text-navy hover:bg-navy-50",
        gold: "bg-gold text-brand-navy-deep hover:bg-gold-600",
        navy: "bg-brand-navy text-white hover:bg-brand-navy-mid",
      },
      size: { sm: "size-9", md: "size-11", lg: "size-13" },
      round: { true: "rounded-full", false: "" },
    },
    defaultVariants: { variant: "ghost", size: "md", round: false },
  },
);

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> &
  VariantProps<typeof iconButtonVariants> & {
    /** Required: an icon-only button needs a name for screen readers. */
    label: string;
    ref?: Ref<HTMLButtonElement>;
  };

export function IconButton({
  label,
  variant,
  size,
  round,
  className,
  type = "button",
  children,
  ref,
  ...props
}: Props) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      className={cn(iconButtonVariants({ variant, size, round }), className)}
      {...props}
    >
      {children}
    </button>
  );
}
