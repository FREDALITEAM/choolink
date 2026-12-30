import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Props = HTMLAttributes<HTMLDivElement> & {
  /** Interactive cards get a hover border. */
  interactive?: boolean;
};

export function Card({ className, interactive, ...props }: Props) {
  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface shadow-card",
        interactive && "transition-colors hover:border-navy/40",
        className,
      )}
      {...props}
    />
  );
}
