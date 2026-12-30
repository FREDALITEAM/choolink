import type { ButtonHTMLAttributes, Ref } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";

export const buttonVariants = cva(
  "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-[15px] leading-5 font-semibold whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 active:scale-[0.97] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-gold text-brand-navy-deep hover:bg-gold-600",
        secondary: "bg-brand-navy text-white hover:bg-brand-navy-mid active:bg-brand-navy-deep",
        outline:
          "border border-navy/35 bg-surface text-navy hover:border-navy hover:bg-navy-50 dark:border-line dark:hover:border-navy/60",
        ghost: "text-navy hover:bg-navy-100",
        danger: "bg-danger text-white hover:bg-danger/90",
        link: "h-auto min-h-0 rounded-sm px-0 text-navy underline underline-offset-4 hover:text-navy-700",
      },
      size: {
        sm: "h-9 px-3",
        md: "h-11 px-4",
        lg: "h-13 px-6",
      },
      fullWidth: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "primary", size: "md", fullWidth: false },
  },
);

type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    /** Shows a spinner and keeps the button's width. The button is not clickable while loading. */
    loading?: boolean;
    /** Text shown while loading, for example "Placing order…". */
    loadingLabel?: string;
    /** Render the child element (for example a Link) with the button styles. */
    asChild?: boolean;
    ref?: Ref<HTMLButtonElement>;
  };

export function Button({
  className,
  variant,
  size,
  fullWidth,
  loading = false,
  loadingLabel,
  asChild = false,
  disabled,
  children,
  type = "button",
  ref,
  ...props
}: Props) {
  const classes = cn(buttonVariants({ variant, size, fullWidth }), className);

  if (asChild) {
    return (
      <Slot.Root className={classes} ref={ref} {...props}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && loadingLabel ? (
        <>
          <Spinner />
          <span>{loadingLabel}</span>
        </>
      ) : loading ? (
        <>
          {/* The idle label stays in the layout, hidden, so the width does not jump. */}
          <span className="invisible inline-flex items-center gap-2">{children}</span>
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner />
            <span className="sr-only">Loading</span>
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
