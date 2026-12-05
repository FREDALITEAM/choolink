"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Cloche } from "@/components/ui/Cloche";
import { ErrorState } from "@/components/ui/ErrorState";
import { ApiError } from "@/lib/api/errors";
import { formatGhs } from "@/lib/format/money";
import { readPayingFor, type PayingFor } from "@/features/payForMe/payingFor";
import { FAST_POLL_FOR_MS, readLastOrder, usePaymentStatus, usePayOrder } from "./hooks";
import { RefundPromiseCard } from "./RefundPromiseCard";

type Props = { reference: string | null };

function Panel({
  icon,
  tone,
  title,
  children,
}: {
  icon: React.ReactNode;
  tone: "success" | "danger" | "navy";
  title: string;
  children: React.ReactNode;
}) {
  const toneClass =
    tone === "success"
      ? "bg-success-50 text-success"
      : tone === "danger"
        ? "bg-danger-50 text-danger"
        : "bg-navy-50 text-navy";
  return (
    <Card className="flex flex-col items-center gap-3 p-6 text-center">
      <span
        className={`flex size-16 items-center justify-center rounded-full ${toneClass} motion-safe:animate-confirm`}
      >
        {icon}
      </span>
      <h1 className="text-[22px] leading-7 font-bold text-navy">{title}</h1>
      {children}
    </Card>
  );
}

/**
 * The page Paystack sends the payer back to. It only reads the payment (the API verifies it with Paystack), so reloading or
 * reopening it later is always safe: no second order and no second charge.
 */
export function PaymentResultView({ reference }: Props) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [lastOrder, setLastOrder] = useState<string | null>(null);
  const [payingFor, setPayingFor] = useState<PayingFor | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const at = Date.now();
      setStartedAt(at);
      setNow(at);
      setLastOrder(readLastOrder());
      if (reference) setPayingFor(readPayingFor(reference));
    }, 0);
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, [reference]);

  const status = usePaymentStatus(startedAt === null ? null : reference, startedAt ?? 0);
  const pay = usePayOrder();
  const [redirecting, setRedirecting] = useState(false);

  if (!reference) {
    return (
      <Panel
        icon={<CircleAlert size={32} strokeWidth={1.75} aria-hidden />}
        tone="danger"
        title="We can't find this payment"
      >
        <p className="text-[15px] text-ink-muted">
          The link is missing its payment reference. Your orders show what was paid.
        </p>
        <Button asChild variant="outline">
          <Link href={"/orders" as Route}>Go to my orders</Link>
        </Button>
      </Panel>
    );
  }

  if (redirecting) return <Cloche label="Taking you to Paystack…" size="lg" className="my-12" />;

  if (status.isError) {
    if (status.error instanceof ApiError && status.error.status === 404) {
      return (
        <Panel
          icon={<CircleAlert size={32} strokeWidth={1.75} aria-hidden />}
          tone="danger"
          title="We can't find this payment"
        >
          <p className="text-[15px] text-ink-muted">
            Check the link, or open your orders to see what was paid.
          </p>
          <Button asChild variant="outline">
            <Link href={"/orders" as Route}>Go to my orders</Link>
          </Button>
        </Panel>
      );
    }
    return (
      <ErrorState
        error={status.error}
        onRetry={() => void status.refetch()}
        retrying={status.isFetching}
      />
    );
  }

  const data = status.data;
  const waitedLong = startedAt !== null && now !== null && now - startedAt >= FAST_POLL_FOR_MS;
  const orderHref = (lastOrder ? `/orders/${lastOrder}` : "/orders") as Route;

  if (!data || data.status === "PENDING") {
    if (!waitedLong) return <Cloche label="Confirming your payment…" size="lg" className="my-12" />;
    return (
      <Panel
        icon={<Clock3 size={32} strokeWidth={1.75} aria-hidden />}
        tone="navy"
        title="Still confirming"
      >
        <p aria-live="polite" className="text-[15px] leading-[22px] text-ink-muted">
          We&apos;re still waiting for Paystack to confirm. This can take a minute. We&apos;ll
          notify you. You can leave this page; nothing is charged twice.
        </p>
        {data?.payerKind === "CUSTOMER" ? (
          <Button asChild variant="outline">
            <Link href={orderHref}>Check my order</Link>
          </Button>
        ) : null}
      </Panel>
    );
  }

  if (data.status === "PAID") {
    if (data.refundedAsDuplicate) {
      return (
        <Panel
          icon={<CircleAlert size={32} strokeWidth={1.75} aria-hidden />}
          tone="navy"
          title="This meal was already paid for"
        >
          <p className="text-[15px] leading-[22px] text-ink-muted">
            Someone paid for order {data.orderCode} just before you. ChooLink will return your
            payment to the account you paid with.
          </p>
          <RefundPromiseCard refunds={data.refunds} />
        </Panel>
      );
    }
    if (data.payerKind === "CUSTOMER") {
      return (
        <Panel
          icon={<CheckCircle2 size={36} strokeWidth={1.75} aria-hidden />}
          tone="success"
          title="Your order is confirmed. Enjoy your chop!"
        >
          <p className="text-[15px] leading-[22px] text-ink">
            Order <strong className="tabular-nums">{data.orderCode}</strong> from {data.vendorName}{" "}
            · {formatGhs(data.orderAmountGhs ?? data.amountGhs)} paid.
          </p>
          <p className="text-[15px] leading-[22px] text-ink-muted">
            {data.vendorName} now has a few minutes to accept it. We&apos;ll keep you posted.
          </p>
          <Button asChild size="lg">
            <Link href={orderHref}>View order</Link>
          </Button>
          <RefundPromiseCard refunds={data.refunds} />
        </Panel>
      );
    }
    return (
      <Panel
        icon={<CheckCircle2 size={36} strokeWidth={1.75} aria-hidden />}
        tone="success"
        title={
          data.payerKind === "PAY_FOR_ME" && payingFor?.name
            ? `Thank you! ${payingFor.name}'s meal is paid for.`
            : data.payerKind === "COMMUNITY"
              ? "Thank you! You covered someone's meal."
              : "Thank you! The meal is paid for."
        }
      >
        <p className="text-[15px] leading-[22px] text-ink">
          You paid {formatGhs(data.orderAmountGhs ?? data.amountGhs)} for order{" "}
          <strong className="tabular-nums">{data.orderCode}</strong> from {data.vendorName}. The
          vendor now prepares it, and you made someone&apos;s day.
        </p>
        <RefundPromiseCard refunds={data.refunds} />
      </Panel>
    );
  }

  return (
    <Panel
      icon={<CircleAlert size={32} strokeWidth={1.75} aria-hidden />}
      tone="danger"
      title="The payment did not go through"
    >
      <p className="text-[15px] leading-[22px] text-ink-muted">
        Nothing was charged. You can try again.
      </p>
      {data.payerKind === "CUSTOMER" && lastOrder ? (
        <Button
          size="lg"
          loading={pay.isPending}
          loadingLabel="Opening Paystack…"
          onClick={async () => {
            const payment = await pay.mutateAsync(lastOrder).catch(() => null);
            if (payment?.authorizationUrl) {
              setRedirecting(true);
              window.location.assign(payment.authorizationUrl);
            }
          }}
        >
          Try again
        </Button>
      ) : null}
      {data.payerKind === "CUSTOMER" ? (
        <Button asChild variant="outline">
          <Link href={orderHref}>View order</Link>
        </Button>
      ) : null}
    </Panel>
  );
}
