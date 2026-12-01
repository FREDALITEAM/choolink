import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { RefreshAppButton } from "@/components/shared/RefreshAppButton";
import { Logo } from "@/components/ui/Logo";

type Props = {
  children: ReactNode;
  /** The Paystack trust line, for pages where money moves. */
  trustLine?: boolean;
};

/** Logo-only header and a centred column of at most 480px. Used by the public pages and the sign-in screens. */
export function CenteredShell({ children, trustLine = false }: Props) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative flex h-14 items-center justify-center border-b border-line bg-white pt-[env(safe-area-inset-top)]">
        <Link
          href="/"
          className="rounded-lg p-2 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <Logo />
        </Link>
        <div className="absolute right-4">
          <RefreshAppButton />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-4 px-4 py-6 md:py-10">
        {children}
      </main>
      {trustLine ? (
        <footer className="flex items-center justify-center gap-2 px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-[13px] leading-[18px] font-medium text-ink-muted">
          <ShieldCheck size={16} strokeWidth={1.75} aria-hidden />
          Payments are processed securely by Paystack.
        </footer>
      ) : null}
    </div>
  );
}
