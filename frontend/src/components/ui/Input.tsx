import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "w-full rounded-lg border border-line bg-white px-3 text-[15px] leading-[22px] text-ink placeholder:text-ink-muted transition-colors focus-visible:border-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-navy-50 disabled:text-ink-muted aria-[invalid=true]:border-danger";

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** Content inside the left edge, for example a currency or country chip. */
  prefix?: ReactNode;
  /** Content inside the right edge, for example a "%" unit. */
  suffix?: ReactNode;
  ref?: Ref<HTMLInputElement>;
};

const adornment =
  "pointer-events-none absolute inset-y-0 flex items-center text-[15px] font-semibold text-ink-muted";

export function Input({ className, prefix, suffix, type = "text", ref, ...props }: InputProps) {
  if (!prefix && !suffix) {
    return <input ref={ref} type={type} className={cn(fieldClass, "h-11", className)} {...props} />;
  }
  return (
    <div className="relative">
      {prefix ? <span className={cn(adornment, "left-0 pl-3")}>{prefix}</span> : null}
      <input
        ref={ref}
        type={type}
        className={cn(fieldClass, "h-11", prefix && "pl-14", suffix && "pr-9", className)}
        {...props}
      />
      {suffix ? <span className={cn(adornment, "right-0 pr-3")}>{suffix}</span> : null}
    </div>
  );
}
