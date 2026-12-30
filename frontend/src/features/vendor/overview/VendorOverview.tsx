"use client";

import Link from "next/link";
import type { Route } from "next";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowUpRight,
  BarChart3,
  ChefHat,
  CheckCircle2,
  Circle,
  ClipboardList,
  Plus,
  Sparkles,
  Star,
  Store,
} from "lucide-react";
import { StatCard } from "@/components/shared/StatCard";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { formatDate } from "@/lib/format/dates";
import { formatGhs, ghsToPesewas } from "@/lib/format/money";
import { AvailabilityControls } from "../StoreStatusControl";
import { PayoutsDashboardCard } from "../payouts/PayoutsView";
import { useVendor } from "../VendorContext";
import {
  useMeals,
  useMyVendor,
  useResubmit,
  useVendorAnalytics,
  useVendorBalance,
  useVendorOrders,
  useVendorReliability,
} from "../hooks";
import { BoardCard } from "../orders/OrdersBoard";
import { useVendorRefundPolicy } from "../refund-policy/policy";
import { VendorShareCard } from "../share/VendorShareCard";

type Step = { done: boolean; label: string; href: Route; ownerOnly?: boolean };

/** What a new store still needs. Ticks follow the API's data, refreshed whenever the page regains focus. */
function Checklist({ vendor }: { vendor: PrivateVendorDto }) {
  const { active } = useVendor();
  const meals = useMeals(active.id);
  const live = meals.data?.filter((m) => !m.isArchived) ?? [];
  const steps: Step[] = [
    { done: live.length > 0, label: "Add at least one meal", href: "/vendor/menu/new" as Route },
    {
      done: live.some((m) => m.images.length > 0),
      label: "Add a photo to your meals",
      href: "/vendor/menu" as Route,
    },
    {
      done: vendor.hours.length > 0,
      label: "Set your opening hours",
      href: "/vendor/storefront#hours" as Route,
      ownerOnly: true,
    },
    ...(vendor.deliveryEnabled
      ? [
          {
            done: vendor.deliveryZones.some((z) => z.isActive),
            label: "Add a delivery zone",
            href: "/vendor/storefront#zones" as Route,
            ownerOnly: true,
          },
        ]
      : []),
    {
      done: Boolean(vendor.logoUrl),
      label: "Upload your logo",
      href: "/vendor/storefront#images" as Route,
      ownerOnly: true,
    },
    {
      done: vendor.payout.status !== "NOT_SET",
      label: "Add your payout account",
      href: "/vendor/settings/payout" as Route,
      ownerOnly: true,
    },
  ];
  const done = steps.filter((s) => s.done).length;

  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Get your store ready</h2>
        <span className="text-[13px] font-semibold text-ink-muted tabular-nums">
          {meals.isPending ? "…" : `${done} of ${steps.length} done`}
        </span>
      </div>
      <ul className="flex flex-col">
        {steps.map((step) => {
          const linkable = !step.done && (!step.ownerOnly || active.role === "OWNER");
          const content = (
            <>
              {step.done ? (
                <CheckCircle2
                  size={22}
                  strokeWidth={1.75}
                  className="shrink-0 text-success"
                  aria-hidden
                />
              ) : (
                <Circle
                  size={22}
                  strokeWidth={1.75}
                  className="shrink-0 text-ink-muted"
                  aria-hidden
                />
              )}
              <span
                className={step.done ? "text-ink-muted line-through" : "font-semibold text-navy"}
              >
                {step.label}
              </span>
              <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
            </>
          );
          return (
            <li key={step.label}>
              {linkable ? (
                <Link
                  href={step.href}
                  className="flex min-h-12 items-center gap-3 rounded-lg px-1 text-[15px] hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  {content}
                </Link>
              ) : (
                <div className="flex min-h-12 items-center gap-3 px-1 text-[15px]">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function StatusPanel({ vendor }: { vendor: PrivateVendorDto }) {
  const router = useRouter();
  const { active } = useVendor();
  const resubmit = useResubmit(active.id);
  const policy = useVendorRefundPolicy();
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [resubmitError, setResubmitError] = useState<string | null>(null);
  const [forcePolicyAcceptance, setForcePolicyAcceptance] = useState(false);
  const needsPolicyAcceptance = vendor.refundPolicy.needsAcceptance || forcePolicyAcceptance;

  async function sendBack() {
    setResubmitError(null);
    try {
      await resubmit.mutateAsync(
        needsPolicyAcceptance && policy.data
          ? {
              acceptRefundPolicy: true,
              refundPolicyVersion: policy.data.version,
            }
          : undefined,
      );
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        if (error.key === "policy_version_outdated") {
          setPolicyAccepted(false);
          await policy.refetch();
          setResubmitError("The policy was updated, please read it again.");
          return;
        }
        if (error.key === "refund_policy_not_accepted") {
          setPolicyAccepted(false);
          setForcePolicyAcceptance(true);
          await policy.refetch();
        }
      }
      setResubmitError(errorMessage(error));
    }
  }

  switch (vendor.status) {
    case "PENDING_REVIEW":
      return (
        <FormAlert tone="info">
          <strong>We&apos;re reviewing your application.</strong> This usually takes a working day.
          Meanwhile, set up your menu and storefront so you can start selling as soon as you&apos;re
          approved.
        </FormAlert>
      );
    case "CHANGES_REQUESTED":
      return (
        <Card className="flex flex-col gap-3 border-warning/40 bg-warning-50 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-navy">ChooLink asked for changes</h2>
          {vendor.reviewNote ? (
            <p className="text-[15px] leading-[22px] text-ink">&ldquo;{vendor.reviewNote}&rdquo;</p>
          ) : null}
          {active.role === "OWNER" ? (
            <>
              <p className="text-[15px] leading-[22px] text-ink">
                Make the changes in your storefront, menu or payout, then send it back for review.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <Link href={"/vendor/storefront" as Route}>Edit storefront</Link>
                </Button>
                <NetworkButton
                  loading={resubmit.isPending}
                  loadingLabel="Sending…"
                  disabled={
                    needsPolicyAcceptance &&
                    (!policyAccepted || !policy.data || policy.isPending)
                  }
                  onClick={() => void sendBack()}
                >
                  Send for review again
                </NetworkButton>
              </div>
              {needsPolicyAcceptance ? (
                <Card className="flex flex-col gap-3 border-warning/40 bg-white p-4">
                  <h3 className="font-bold text-navy">
                    Updated refund policy · version {policy.data?.version ?? vendor.refundPolicy.currentVersion}
                  </h3>
                  {policy.isError ? (
                    <ErrorState error={policy.error} onRetry={() => void policy.refetch()} />
                  ) : policy.data ? (
                    <>
                      <p className="text-[14px] leading-5 text-ink-muted">{policy.data.summary}</p>
                      <div className="max-h-56 overflow-y-auto rounded-lg border border-line p-3">
                        <SafeMarkdown source={policy.data.body} />
                      </div>
                      <Checkbox
                        checked={policyAccepted}
                        onCheckedChange={setPolicyAccepted}
                      >
                        I have read and accept the ChooLink Vendor Refund Policy (version{" "}
                        {policy.data.version}).
                      </Checkbox>
                    </>
                  ) : (
                    <Skeleton className="h-28 rounded-lg" />
                  )}
                  <Link
                    href={"/vendor/refund-policy" as Route}
                    className="w-fit font-semibold text-navy underline"
                  >
                    Read the full policy
                  </Link>
                </Card>
              ) : null}
              {resubmitError ? (
                <FormAlert tone="error">{resubmitError}</FormAlert>
              ) : null}
            </>
          ) : (
            <p className="text-[15px] leading-[22px] text-ink">
              The owner needs to make these changes.
            </p>
          )}
        </Card>
      );
    case "REJECTED":
      return (
        <Card className="flex flex-col gap-2 border-danger/30 bg-danger-50 p-4 md:p-5">
          <h2 className="text-[18px] leading-6 font-bold text-danger">
            Your application was declined
          </h2>
          {vendor.reviewNote ? (
            <p className="text-[15px] leading-[22px] text-ink">&ldquo;{vendor.reviewNote}&rdquo;</p>
          ) : null}
          <p className="text-[15px] leading-[22px] text-ink">
            If you think this is a mistake, contact ChooLink support.
          </p>
        </Card>
      );
    case "SUSPENDED":
      return (
        <FormAlert>
          <strong>Your store is suspended.</strong> Customers can&apos;t order and you can&apos;t
          accept new orders, but please finish the paid orders you have.
          {vendor.reviewNote ? ` Reason: ${vendor.reviewNote}` : ""}
        </FormAlert>
      );
    default:
      return null;
  }
}

function PayoutBanner({ vendor }: { vendor: PrivateVendorDto }) {
  const { active } = useVendor();
  if (vendor.payout.ready || vendor.status === "REJECTED") return null;
  const text =
    vendor.payout.status === "FAILED"
      ? `Your payout account was refused by Paystack${vendor.payout.error ? `: ${vendor.payout.error}` : "."}`
      : vendor.payout.status === "NOT_SET"
        ? "Add a payout account so ChooLink can pay you."
        : vendor.status === "VERIFIED"
          ? "Your payout account is still being set up."
          : "Your payout account is set up once your store is approved.";
  return (
    <FormAlert tone={vendor.payout.status === "FAILED" ? "error" : "info"}>
      {text} Customers can only order once it is active.{" "}
      {active.role === "OWNER" ? (
        <Link href={"/vendor/settings/payout" as Route} className="font-semibold underline">
          Payout settings
        </Link>
      ) : (
        "Ask the owner to check it."
      )}
    </FormAlert>
  );
}

function Today() {
  const { active } = useVendor();
  const analytics = useVendorAnalytics(active.id, { period: "today" });
  const orders = useVendorOrders(active.id, "new");
  const money = analytics.data?.money;
  const counts = analytics.data?.orders;

  return (
    <>
      <section aria-labelledby="today" className="flex flex-col gap-3">
        <h2 id="today" className="text-[18px] leading-6 font-bold text-navy">
          Today
        </h2>
        {analytics.isError ? (
          <ErrorState
            error={analytics.error}
            onRetry={() => void analytics.refetch()}
            retrying={analytics.isFetching}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Paid orders"
              value={counts ? String(counts.total) : undefined}
              loading={!counts}
              className="border-navy-100 bg-navy-50"
            />
            <StatCard
              label="Completed"
              value={counts ? String(counts.completed) : undefined}
              loading={!counts}
              className="border-success/20 bg-success-50"
            />
            <StatCard
              label="Sales"
              value={money ? formatGhs(money.grossSalesGhs) : undefined}
              loading={!money}
              className="border-gold/30 bg-gold-100/60"
            />
            <StatCard
              label="Your earnings"
              value={money ? formatGhs(money.netEarningsGhs) : undefined}
              loading={!money}
              className="border-navy-100 bg-white"
            />
            <StatCard
              label="Refunded / not completed"
              value={
                money
                  ? `${money.refundedOrders} order${money.refundedOrders === 1 ? "" : "s"}, ${formatGhs(money.refundsGhs)}`
                  : undefined
              }
              loading={!money}
              className="border-line bg-white"
            />
          </div>
        )}
        {active.role === "OWNER" && money?.payouts ? (
          <PayoutsDashboardCard payouts={money.payouts} />
        ) : null}
      </section>
      <section aria-labelledby="waiting" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="waiting" className="text-[18px] leading-6 font-bold text-navy">
            Waiting for you
          </h2>
          <Link
            href={"/vendor/orders" as Route}
            className="text-[15px] font-semibold text-navy underline-offset-4 hover:underline"
          >
            All orders
          </Link>
        </div>
        {orders.isPending ? (
          <Skeleton className="h-32 rounded-xl" />
        ) : orders.isError ? (
          <ErrorState
            error={orders.error}
            onRetry={() => void orders.refetch()}
            retrying={orders.isFetching}
          />
        ) : orders.data.data.length === 0 ? (
          <EmptyState
            title="No new orders"
            description="New orders appear here within a few seconds."
          />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {orders.data.data.map((order) => (
              <li key={order.id}>
                <BoardCard order={order} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const LINKS = [
  { href: "/vendor/orders", label: "Orders", description: "Manage incoming orders", icon: ClipboardList },
  { href: "/vendor/menu", label: "Menu", description: "Update meals and prices", icon: ChefHat },
  { href: "/vendor/storefront", label: "Storefront", description: "Edit your shop details", icon: Store },
  { href: "/vendor/analytics", label: "Analytics", description: "Review your performance", icon: BarChart3 },
  { href: "/vendor/reviews", label: "Reviews", description: "Hear from your customers", icon: Star },
] as const;

function ReliabilityCard({ vendorId }: { vendorId: string }) {
  const reliability = useVendorReliability(vendorId);
  if (reliability.isPending) return <Skeleton className="h-52 rounded-2xl" />;
  if (reliability.isError) {
    return (
      <ErrorState
        error={reliability.error}
        onRetry={() => void reliability.refetch()}
        retrying={reliability.isFetching}
      />
    );
  }

  const data = reliability.data;
  const measured = data.enoughOrders && data.reliabilityPercent !== null;
  return (
    <Card className="flex flex-col gap-4 border-navy-100 bg-white p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Order reliability</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            A helpful view of how orders are going over the last {data.periodDays} days.
          </p>
        </div>
        {measured ? (
          <p className="rounded-full bg-success-50 px-3 py-1.5 text-[14px] leading-5 font-bold text-success">
            {String(data.reliabilityPercent)}% of your paid orders went through
          </p>
        ) : (
          <p className="rounded-xl bg-navy-50 px-3 py-2 text-[13px] leading-5 font-semibold text-navy">
            We start measuring after {data.minOrders} paid orders
          </p>
        )}
      </div>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          ["Timed out", data.timedOut, "not answered in time"],
          ["Rejected", data.rejected, "orders"],
          ["Cancelled by you", data.cancelledByVendor, "orders"],
        ].map(([label, count, note]) => (
          <div key={String(label)} className="rounded-xl border border-line bg-canvas p-3">
            <dt className="text-[12px] leading-4 font-semibold text-ink-muted">{label}</dt>
            <dd className="mt-1 text-[22px] leading-7 font-extrabold text-navy tabular-nums">
              {count}
            </dd>
            <p className="text-[11px] leading-4 text-ink-muted">{note}</p>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-3 text-[13px] leading-[18px] text-ink-muted">
        <p>
          You accept in about{" "}
          <span className="font-bold text-navy">
            {data.avgAcceptMinutes === null ? "—" : `${String(data.avgAcceptMinutes)} min`}
          </span>
        </p>
        <p>
          You prepare in about{" "}
          <span className="font-bold text-navy">
            {data.avgPrepMinutes === null ? "—" : `${String(data.avgPrepMinutes)} min`}
          </span>
        </p>
      </div>
      {data.belowLevel ? (
        <div className="flex flex-col gap-1 rounded-xl border border-warning/40 bg-warning-50 px-3 py-2.5 text-[13px] leading-5 text-navy">
          <p className="font-bold">A gentle heads-up</p>
          <p>Pause new orders when you are too busy so customers are not let down.</p>
        </div>
      ) : null}
    </Card>
  );
}

export function VendorOverview() {
  const { active } = useVendor();
  const query = useMyVendor(active.id);
  const balance = useVendorBalance(active.id, active.role === "OWNER");

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <section
        aria-labelledby="vendor-overview-title"
        className="relative isolate overflow-hidden rounded-2xl bg-brand-navy text-white shadow-raised md:rounded-3xl"
      >
        {query.data?.coverUrl ? (
          <Image
            src={query.data.coverUrl}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 1200px"
            unoptimized
            className="object-cover"
          />
        ) : null}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-brand-navy-deep/75 via-brand-navy/50 to-brand-navy/25"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-20 -top-32 size-80 rounded-full border border-white/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-20 size-60 rounded-full border border-gold/25"
        />
        <div className="relative flex flex-col gap-5 p-5 sm:p-7 md:flex-row md:items-center md:justify-between md:gap-8 md:p-9">
          <div className="flex max-w-2xl flex-col items-start gap-3">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
              <Sparkles size={14} strokeWidth={2} aria-hidden />
              Vendor dashboard
            </p>
            <div className="flex flex-col gap-2">
              <h1
                id="vendor-overview-title"
                className="text-[28px] leading-[1.1] font-extrabold tracking-[-0.03em] text-white sm:text-[34px] md:text-[38px]"
              >
                {query.data ? query.data.name : "Your kitchen, at a glance"}
              </h1>
              <p className="max-w-xl text-[14px] leading-[22px] text-white/75 sm:text-[15px]">
                Keep your store running smoothly. Check today&apos;s orders, track sales, and make
                quick updates to your business.
              </p>
            </div>
          </div>
          {query.data && query.data.status !== "REJECTED" ? (
            <Link
              href={"/vendor/menu/new" as Route}
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-gold px-5 py-3 text-[15px] leading-5 font-bold text-brand-navy-deep shadow-card transition-colors hover:bg-gold-600 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-navy focus-visible:outline-none"
            >
              <Plus size={19} strokeWidth={2.25} aria-hidden />
              Add a meal
            </Link>
          ) : null}
        </div>
      </section>
      {query.isPending ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          {active.role === "OWNER" && balance.data && (ghsToPesewas(balance.data.owedGhs) ?? 0) > 0 ? (
            <Link
              href={"/vendor/balance" as Route}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning-50 px-4 py-3 text-[15px] font-semibold text-navy hover:border-warning focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
            >
              <span>
                You owe {formatGhs(balance.data.owedGhs)}
                {balance.data.repayBy ? ` · repay by ${formatDate(balance.data.repayBy)}` : ""}
              </span>
            </Link>
          ) : null}
          <VendorShareCard vendorId={active.id} />
          {query.data.refundPolicy.needsAcceptance ? (
            <FormAlert tone="error">
              {active.role === "OWNER" ? (
                <>
                  We updated our vendor refund policy.{" "}
                  <Link href={"/vendor/refund-policy" as Route} className="font-semibold underline">
                    Read and accept version {query.data.refundPolicy.currentVersion}.
                  </Link>
                </>
              ) : (
                "We updated our vendor refund policy. Ask the store owner to accept the updated policy."
              )}
            </FormAlert>
          ) : null}
          <StatusPanel key={active.id} vendor={query.data} />
          <PayoutBanner vendor={query.data} />
          {query.data.status !== "REJECTED" ? <ReliabilityCard vendorId={active.id} /> : null}
          {query.data.status === "VERIFIED" || query.data.status === "SUSPENDED" ? <Today /> : null}
          {query.data.status === "PENDING_REVIEW" || query.data.status === "CHANGES_REQUESTED" ? (
            <Checklist vendor={query.data} />
          ) : null}
          {query.data.status !== "REJECTED" ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="flex flex-col gap-4 border-navy-100 bg-navy-50/70 p-4 md:p-5">
                <div className="flex flex-col gap-1">
                  <h2 className="text-[18px] leading-6 font-bold text-navy">Store status</h2>
                  <p className="text-[13px] leading-[18px] text-ink-muted">
                    Choose when customers can place an order.
                  </p>
                </div>
                <AvailabilityControls vendor={query.data} />
              </Card>
              <nav aria-label="Quick links" className="grid grid-cols-2 content-start gap-3">
                {LINKS.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href as Route}
                    className="group flex min-h-28 flex-col items-start justify-between gap-3 rounded-xl border border-line bg-white p-4 text-navy shadow-card transition-all hover:-translate-y-0.5 hover:border-gold/60 hover:shadow-raised focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none sm:min-h-32"
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="grid size-10 place-items-center rounded-xl bg-gold-100 text-navy">
                        <link.icon size={20} strokeWidth={1.8} aria-hidden />
                      </span>
                      <ArrowUpRight
                        size={17}
                        strokeWidth={1.8}
                        aria-hidden
                        className="text-ink-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                      />
                    </span>
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[15px] leading-5 font-bold">{link.label}</span>
                      <span className="text-[12px] leading-4 font-medium text-ink-muted">
                        {link.description}
                      </span>
                    </span>
                  </Link>
                ))}
              </nav>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
