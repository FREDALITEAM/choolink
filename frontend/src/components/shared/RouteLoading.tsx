import { LogoSymbol } from "@/components/ui/Logo";
import { Skeleton } from "@/components/ui/Skeleton";

type Props = {
  variant: "marketplace" | "auth" | "workspace" | "console";
};

const COPY = {
  marketplace: "Finding something delicious",
  auth: "Getting things ready",
  workspace: "Opening your workspace",
  console: "Preparing the console",
} as const;

function BrandStatus({ variant }: Props) {
  return (
    <div className="flex items-center gap-3">
      <span className="relative grid size-14 shrink-0 place-items-center">
        <span
          aria-hidden
          className="absolute inset-0 rounded-full border-2 border-navy/10 border-t-gold motion-safe:animate-spin"
        />
        <span className="grid size-10 place-items-center rounded-[14px] bg-surface shadow-card">
          <LogoSymbol className="size-8" />
        </span>
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-extrabold tracking-tight text-navy">ChooLink</span>
        <span className="text-xs font-medium text-ink-muted">{COPY[variant]}…</span>
      </span>
    </div>
  );
}

function AuthLoading() {
  return (
    <main className="grid min-h-[70svh] place-items-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 shadow-raised sm:p-9">
        <BrandStatus variant="auth" />
        <div aria-hidden className="mt-8 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-full max-w-xs" />
          </div>
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="mt-1 h-12 rounded-xl" />
        </div>
      </div>
    </main>
  );
}

function MarketplaceLoading() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="mb-3 text-xs font-bold tracking-[0.16em] text-gold-600 uppercase">
            Made for good food
          </p>
          <Skeleton className="h-9 w-56 max-w-[75vw]" />
        </div>
        <BrandStatus variant="marketplace" />
      </div>
      <div aria-hidden className="mb-7 flex gap-2 overflow-hidden">
        {[88, 104, 76, 96, 112].map((width, index) => (
          <Skeleton key={index} className="h-10 shrink-0 rounded-full" style={{ width }} />
        ))}
      </div>
      <div aria-hidden className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="overflow-hidden rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-3">
            <Skeleton className="aspect-[1.25] rounded-xl" />
            <div className="flex flex-col gap-2 p-2 pt-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-2/3" />
              <div className="mt-1 flex items-center justify-between">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="size-8 rounded-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}

function WorkspaceLoading({ variant }: { variant: "workspace" | "console" }) {
  const navItems = variant === "workspace" ? 6 : 8;
  return (
    <main className="min-h-dvh bg-canvas">
      <div className="flex min-h-dvh">
        <aside aria-hidden className="hidden w-64 shrink-0 border-r border-line bg-surface p-5 lg:block">
          <div className="mb-9 flex items-center gap-3">
            <LogoSymbol className="size-10" />
            <Skeleton className="h-5 w-24" />
          </div>
          <div className="flex flex-col gap-2">
            {Array.from({ length: navItems }, (_, index) => (
              <Skeleton key={index} className="h-11 rounded-xl" />
            ))}
          </div>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="flex min-h-[76px] items-center justify-between border-b border-line bg-surface px-4 sm:px-7">
            <div className="flex items-center gap-3">
              <div className="lg:hidden">
                <LogoSymbol className="size-9" />
              </div>
              <Skeleton className="h-6 w-36" />
            </div>
            <BrandStatus variant={variant} />
          </header>
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-7">
            <div aria-hidden className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-52" />
                <Skeleton className="h-4 w-72 max-w-[75vw]" />
              </div>
              <Skeleton className="h-10 w-32 rounded-xl" />
            </div>
            <div aria-hidden className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                  <Skeleton className="mb-5 size-10 rounded-xl" />
                  <Skeleton className="mb-2 h-3 w-24" />
                  <Skeleton className="h-7 w-32" />
                </div>
              ))}
            </div>
            <div aria-hidden className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
              <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <Skeleton className="mb-5 h-5 w-40" />
                <Skeleton className="h-56 rounded-xl" />
              </div>
              <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <Skeleton className="mb-5 h-5 w-36" />
                <div className="flex flex-col gap-4">
                  {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-11 rounded-xl" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export function RouteLoading({ variant }: Props) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" aria-label={COPY[variant]}>
      {variant === "auth" ? (
        <AuthLoading />
      ) : variant === "marketplace" ? (
        <MarketplaceLoading />
      ) : (
        <WorkspaceLoading variant={variant} />
      )}
    </div>
  );
}
