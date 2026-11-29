import Link from "next/link";
import type { Route } from "next";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

type Props = {
  title?: string;
  description?: string;
  homeHref?: Route;
  homeLabel?: string;
  className?: string;
};

/** A calm "you don't have access" state: no blame, one way out. */
export function AccessDenied({
  title = "You don't have access to this",
  description = "If you think you should, ask the person who manages your account.",
  homeHref = "/",
  homeLabel = "Back to ChooLink",
  className,
}: Props) {
  return (
    <div
      role="status"
      className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-navy-100 text-navy">
        <Lock size={28} strokeWidth={1.75} aria-hidden />
      </span>
      <h1 className="text-[20px] leading-[26px] font-bold text-navy">{title}</h1>
      <p className="max-w-sm text-[15px] leading-[22px] text-ink-muted">{description}</p>
      <Button asChild className="mt-1">
        <Link href={homeHref}>{homeLabel}</Link>
      </Button>
    </div>
  );
}
