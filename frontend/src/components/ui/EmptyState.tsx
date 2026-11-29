import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  description?: string;
  /** At most one action. */
  action?: ReactNode;
  className?: string;
  /** Use 1 when this state is the whole page. */
  headingLevel?: 1 | 2;
};

/** Navy line illustration with one gold accent, a title, one sentence and at most one action. */
export function EmptyState({ title, description, action, className, headingLevel = 2 }: Props) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <div className={cn("flex flex-col items-center gap-3 px-6 py-10 text-center", className)}>
      <svg viewBox="0 0 96 96" fill="none" aria-hidden className="size-24">
        <path
          d="M16 52h64a32 32 0 0 1-64 0Z"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinejoin="round"
          className="text-navy"
        />
        <path
          d="M12 52h72"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-navy"
        />
        <path
          d="M34 36c-4-4-4-8 0-12M48 38c-4-4-4-8 0-12M62 36c-4-4-4-8 0-12"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-gold"
        />
      </svg>
      <Heading className="text-[18px] leading-6 font-bold text-navy">{title}</Heading>
      {description ? (
        <p className="max-w-xs text-[15px] leading-[22px] text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
