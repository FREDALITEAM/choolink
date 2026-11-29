import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Check, Clock3, ShieldCheck, Store } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApplyWizard } from "@/features/vendor/apply/ApplyWizard";
import { getMe } from "@/lib/auth/server";
import { redirect } from "next/navigation";

export const metadata = { title: "Sell on ChooLink" };

const APPLICATION_STEPS = [
  "Tell us about your business",
  "Choose how you serve customers",
  "Verify the business owner",
  "Set up your payouts",
  "Review and submit",
];

/** Signed-in customers only; someone who already has a workspace goes to it. */
async function Gate() {
  const me = await getMe();
  if (!me) redirect("/login?next=%2Fvendor%2Fapply");
  if (me.vendors.length > 0) redirect("/vendor");
  return <ApplyWizard ownerName={`${me.firstName} ${me.lastName}`.trim()} phone={me.phone} />;
}

function ApplicationSkeleton() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-5 shadow-card sm:p-8">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-2 w-full" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-48" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

export default function VendorApplyPage() {
  return (
    <div className="min-h-dvh bg-[#f7f8fb]">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <Logo />
          </Link>
          <Link
            href="/sell"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-[14px] font-semibold text-ink-muted hover:bg-navy-50 hover:text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <ArrowLeft size={17} aria-hidden />
            <span className="hidden sm:inline">Back to selling on ChooLink</span>
            <span className="sm:hidden">Back</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1200px] gap-8 px-4 py-6 sm:px-6 sm:py-10 lg:grid-cols-[.8fr_1.2fr] lg:gap-12 lg:px-8">
        <aside className="flex flex-col gap-6 lg:sticky lg:top-10 lg:self-start">
          <div className="flex flex-col items-start gap-4">
            <span className="grid size-12 place-items-center rounded-2xl bg-gold text-navy shadow-card">
              <Store size={24} strokeWidth={1.8} aria-hidden />
            </span>
            <div className="flex flex-col gap-3">
              <p className="text-[12px] leading-4 font-bold tracking-[0.14em] text-gold-600 uppercase">
                Seller application
              </p>
              <h1 className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.035em] text-navy sm:text-[38px]">
                Let&apos;s get your kitchen on the map.
              </h1>
              <p className="max-w-lg text-[15px] leading-6 text-ink-muted">
                A few details help us set up your store and make it easy for nearby customers to
                order from you.
              </p>
            </div>
          </div>

          <section aria-labelledby="application-steps" className="flex flex-col gap-3">
            <h2 id="application-steps" className="text-[15px] font-bold text-navy">
              Your application
            </h2>
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {APPLICATION_STEPS.map((step, index) => (
                <li
                  key={step}
                  className="flex items-center gap-3 rounded-xl border border-line bg-white/80 p-3"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy-50 text-[13px] font-bold text-navy">
                    {index + 1}
                  </span>
                  <span className="text-[13px] leading-[18px] font-semibold text-ink">{step}</span>
                </li>
              ))}
            </ol>
          </section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div className="flex items-start gap-3 rounded-xl border border-success/20 bg-success/5 p-4">
              <ShieldCheck size={19} className="mt-0.5 shrink-0 text-success" aria-hidden />
              <p className="text-[13px] leading-[19px] text-ink">
                Your Ghana Card number is only visible to ChooLink&apos;s review team.
              </p>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-line bg-white/80 p-4">
              <Clock3 size={19} className="mt-0.5 shrink-0 text-navy" aria-hidden />
              <p className="text-[13px] leading-[19px] text-ink">
                Your progress is saved in this browser, so you can pause and come back later.
              </p>
            </div>
          </div>
          <p className="hidden items-center gap-2 text-[12px] font-medium text-ink-muted lg:flex">
            <Check size={15} className="text-success" aria-hidden />
            You can add or update your menu after applying.
          </p>
        </aside>

        <section aria-label="Application form" className="min-w-0">
          <Suspense fallback={<ApplicationSkeleton />}>
            <Gate />
          </Suspense>
        </section>
      </main>
    </div>
  );
}
