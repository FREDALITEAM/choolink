import type { Route } from "next";
import Link from "next/link";
import { ArrowRight, Check, ChefHat, Clock3, MapPin, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export const metadata = {
  title: "Sell on ChooLink",
  description: "Sell your food to customers near you on ChooLink.",
};

const STEPS = [
  ["Apply", "Tell us about your kitchen, your menu and where you serve."],
  ["We review", "Our team checks your details and keeps you updated."],
  ["Set up your menu", "Add meal photos, prices and your pickup or delivery options."],
  ["Start selling", "Go live and receive orders from hungry customers nearby."],
] as const;

const NEEDS = [
  "A ChooLink account in your name",
  "Your Ghana Card number",
  "A Mobile Money or bank account for payouts",
  "Your business location and a nearby landmark",
];

const BENEFITS = [
  {
    icon: MapPin,
    title: "Reach nearby customers",
    description: "Help people in your area discover the food you make best.",
  },
  {
    icon: WalletCards,
    title: "Get paid securely",
    description: "Receive your share of each order through your payout account.",
  },
  {
    icon: Clock3,
    title: "Run it your way",
    description: "Set your menu, preparation time and how customers get their food.",
  },
] as const;

export default function SellPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-12 py-5 md:gap-16 md:py-10">
      <section className="relative isolate overflow-hidden rounded-[28px] bg-gradient-to-br from-navy-900 via-navy to-navy-700 px-6 py-9 text-white sm:px-10 sm:py-12 md:px-14 md:py-16">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-20 size-80 rounded-full border border-white/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-12 -right-8 size-56 rounded-full border border-gold/25"
        />
        <div className="relative z-10 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
          <div className="flex max-w-2xl flex-col items-start gap-5">
            <p className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
              <ChefHat size={15} aria-hidden />
              For Ghana&apos;s food makers
            </p>
            <div className="flex flex-col gap-3">
              <h1 className="text-[36px] leading-[1.08] font-extrabold tracking-[-0.04em] sm:text-[48px] md:text-[56px]">
                Your food deserves
                <br className="hidden sm:block" /> a bigger table.
              </h1>
              <p className="max-w-xl text-[15px] leading-6 text-white/75 sm:text-[17px] sm:leading-7">
                Bring your kitchen online, meet hungry customers around you and get paid for the
                meals you make with love.
              </p>
            </div>
            <Button
              asChild
              size="lg"
              className="hover:bg-gold-400 min-h-13 rounded-xl bg-gold px-6 font-bold text-navy shadow-card"
            >
              <Link href={"/vendor/apply" as Route}>
                Start your application
                <ArrowRight size={18} aria-hidden />
              </Link>
            </Button>
            <p className="text-[13px] leading-5 text-white/65">
              You&apos;ll need a ChooLink account to apply.
            </p>
          </div>
          <div className="hidden size-44 place-items-center rounded-[32px] border border-white/15 bg-white/10 text-gold shadow-card backdrop-blur-sm md:grid lg:size-52">
            <ChefHat size={90} strokeWidth={1.2} aria-hidden />
          </div>
        </div>
      </section>

      <section aria-labelledby="seller-benefits" className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-[12px] leading-4 font-bold tracking-[0.14em] text-gold-600 uppercase">
            Built for your kitchen
          </p>
          <h2
            id="seller-benefits"
            className="text-[24px] leading-8 font-extrabold tracking-[-0.025em] text-navy sm:text-[30px]"
          >
            More ways to grow your food business
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {BENEFITS.map(({ icon: Icon, title, description }) => (
            <Card key={title} className="flex flex-col gap-4 p-5 md:p-6">
              <span className="bg-gold-50 grid size-11 place-items-center rounded-xl text-navy">
                <Icon size={22} strokeWidth={1.8} aria-hidden />
              </span>
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[17px] leading-6 font-bold text-navy">{title}</h3>
                <p className="text-[14px] leading-[21px] text-ink-muted">{description}</p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="seller-steps" className="grid gap-8 md:grid-cols-[1.15fr_.85fr]">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-[12px] leading-4 font-bold tracking-[0.14em] text-gold-600 uppercase">
              Simple steps
            </p>
            <h2
              id="seller-steps"
              className="text-[24px] leading-8 font-extrabold tracking-[-0.025em] text-navy sm:text-[30px]"
            >
              From your kitchen to their table
            </h2>
          </div>
          <ol className="grid gap-3 sm:grid-cols-2">
            {STEPS.map(([title, text], index) => (
              <li
                key={title}
                className="flex gap-3 rounded-2xl border border-line bg-white p-4 shadow-card"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gold text-[15px] font-extrabold text-navy">
                  {index + 1}
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="text-[15px] leading-[22px] font-bold text-navy">{title}</h3>
                  <p className="text-[14px] leading-[21px] text-ink-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <Card className="flex flex-col gap-5 bg-navy-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-[20px] leading-7 font-extrabold text-navy">Get these ready</h2>
            <p className="text-[14px] leading-[21px] text-ink-muted">
              Having these details nearby makes your application smoother.
            </p>
          </div>
          <ul className="flex flex-col gap-3">
            {NEEDS.map((need) => (
              <li
                key={need}
                className="flex items-start gap-2.5 text-[14px] leading-[21px] text-ink"
              >
                <Check size={17} className="mt-0.5 shrink-0 text-success" aria-hidden />
                {need}
              </li>
            ))}
          </ul>
          <Button asChild size="lg" fullWidth className="min-h-12 rounded-xl">
            <Link href={"/vendor/apply" as Route}>
              Apply to sell
              <ArrowRight size={18} aria-hidden />
            </Link>
          </Button>
        </Card>
      </section>
      <footer className="border-t border-line pt-4 text-[14px] text-ink-muted">
        <Link href={"/vendor-refund-policy" as Route} className="font-semibold text-navy underline">
          Read the Vendor Refund Policy
        </Link>
      </footer>
    </div>
  );
}
