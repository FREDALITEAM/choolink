"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock3,
  HandCoins,
  Link2Off,
  ShieldCheck,
  Store,
  XCircle,
} from "lucide-react";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { FoodImage } from "@/components/shared/FoodImage";
import { Price } from "@/components/shared/Price";
import { Avatar } from "@/components/ui/Avatar";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Cloche } from "@/components/ui/Cloche";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { useMe } from "@/features/auth/hooks";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { PayLinkViewDto } from "@/lib/api/types/community";
import type { PaymentDto } from "@/lib/api/types/order";
import { formatGhs } from "@/lib/format/money";
import { parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { rememberPayingFor } from "./payingFor";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function StateCard({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center gap-3 p-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-navy-50 text-navy">
        {icon}
      </span>
      <h1 className="text-[22px] leading-7 font-bold text-navy">{title}</h1>
      {children}
    </Card>
  );
}

const ICON = { size: 28, strokeWidth: 1.75, "aria-hidden": true } as const;

function NotPayable({ view, override }: { view: PayLinkViewDto; override?: string | null }) {
  const name = view.requester.displayName;
  const reason = override ?? view.notPayableReason;
  if (reason === "ALREADY_PAID") {
    return (
      <StateCard
        icon={<CheckCircle2 {...ICON} />}
        title="This meal has already been paid for. Thank you!"
      >
        <p className="text-[15px] text-ink-muted">
          {name}&apos;s order is on its way to the vendor. Nothing more is needed.
        </p>
      </StateCard>
    );
  }
  if (reason === "EXPIRED") {
    return (
      <StateCard icon={<Clock3 {...ICON} />} title="This link has expired">
        <p className="text-[15px] text-ink-muted">
          Nothing was charged. If {name} still needs help, they can send you a new link.
        </p>
      </StateCard>
    );
  }
  if (reason === "CANCELLED") {
    return (
      <StateCard icon={<XCircle {...ICON} />} title="This request was cancelled">
        <p className="text-[15px] text-ink-muted">
          {name} cancelled this order, so there is nothing to pay.
        </p>
      </StateCard>
    );
  }
  return (
    <StateCard
      icon={<Store {...ICON} />}
      title={`${view.vendor.name} can't take this order right now`}
    >
      <p className="text-[15px] text-ink-muted">
        The vendor is closed or not taking orders at the moment. Nothing was charged; try again
        later.
      </p>
    </StateCard>
  );
}

export function InvalidLink() {
  return (
    <StateCard icon={<Link2Off {...ICON} />} title="This link isn't valid">
      <p className="text-[15px] text-ink-muted">
        Check that you opened the whole link, or ask the person who sent it for a new one.
      </p>
    </StateCard>
  );
}

/** The payer's page for a Pay for Me link. Everything about the order is fixed; the payer only chooses to pay. */
export function PayLinkView({ token, view }: { token: string; view: PayLinkViewDto }) {
  const me = useMe();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<{ email?: string; phone?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const pay = useMutation({
    mutationFn: async (body: { name: string | null; email: string | null; phone: string | null }) =>
      (await api.post<PaymentDto>(`pay/${token}`, { body, noRedirect: true })).data,
  });

  if (stopped === "INVALID") return <InvalidLink />;
  if (stopped) return <NotPayable view={view} override={stopped} />;
  if (!view.payable) return <NotPayable view={view} />;
  if (leaving) return <Cloche label="Taking you to Paystack…" size="lg" className="my-12" />;

  const requester = view.requester.displayName;

  async function submit() {
    const next: typeof errors = {};
    const parsed = parseGhanaPhone(phone);
    if (phone.trim() && !parsed.ok) next.phone = phoneProblemMessage(parsed.problem);
    if (email.trim() && !EMAIL.test(email.trim()))
      next.email = "Enter a valid email address, or leave it empty.";
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0 || pay.isPending) return;
    try {
      const payment = await pay.mutateAsync({
        name: name.trim() || null,
        email: email.trim() || null,
        phone: parsed.ok ? parsed.e164 : null,
      });
      if (!payment.authorizationUrl) {
        setFormError("We couldn't open the payment page. Please try again.");
        return;
      }
      rememberPayingFor({ reference: payment.reference, name: requester, kind: "PAY_FOR_ME" });
      setLeaving(true);
      window.location.assign(payment.authorizationUrl);
    } catch (error) {
      if (error instanceof ApiError && error.key === "payment_request_paid")
        return setStopped("ALREADY_PAID");
      if (error instanceof ApiError && error.key === "payment_request_expired")
        return setStopped("EXPIRED");
      if (error instanceof ApiError && error.key === "payment_request_invalid")
        return setStopped("INVALID");
      setFormError(errorMessage(error));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid px-5 py-6 text-white shadow-card sm:px-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-14 -right-10 size-40 rounded-full border border-gold/20"
        />
        <div className="relative z-10 flex flex-col items-start gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-[11px] leading-4 font-bold tracking-[0.1em] text-gold">
            <HandCoins size={14} strokeWidth={1.8} aria-hidden />
            YƐ MI CHOO…!
          </span>
          <h1 className="text-[23px] leading-7 font-extrabold tracking-[-0.025em] sm:text-[25px] sm:leading-8">
            Help {requester} enjoy a meal
          </h1>
          <p className="max-w-sm text-[14px] leading-5 text-white/75">
            Your payment goes directly toward this order. You don&apos;t need a ChooLink account.
          </p>
          <CountdownPill until={view.expiresAt} purpose="before this link expires" />
        </div>
      </header>

      {view.requester.message ? (
        <figure className="rounded-2xl border border-gold/30 bg-gold-100 px-4 py-4">
          <blockquote className="text-[15px] leading-[22px] text-ink">
            &ldquo;{view.requester.message}&rdquo;
          </blockquote>
          <figcaption className="mt-1 text-[13px] leading-[18px] font-semibold text-navy">
            {requester}
          </figcaption>
        </figure>
      ) : null}

      <Card className="flex flex-col gap-4 rounded-2xl border-line p-4 shadow-card sm:p-5">
        <div className="flex items-center gap-3 rounded-xl bg-navy-50 p-3">
          <Avatar name={view.vendor.name} src={view.vendor.logoUrl} />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold text-navy">{view.vendor.name}</p>
            <p className="text-[13px] leading-[18px] text-ink-muted">
              {view.vendor.area}, {view.vendor.town} ·{" "}
              {view.order.fulfilment === "PICKUP"
                ? "Pickup"
                : `Delivery to ${view.order.deliveryArea ?? "the requester"}`}
            </p>
          </div>
        </div>
        <h2 className="text-[16px] leading-5 font-bold text-navy">The meal you&apos;re covering</h2>
        <ul className="flex flex-col gap-3">
          {view.order.items.map((item, i) => (
            <li key={`${item.mealName}-${i}`} className="flex gap-3">
              <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-navy-50">
                <FoodImage src={item.imageUrl} sizes="64px" />
              </div>
              <div className="flex min-w-0 flex-1 justify-between gap-3">
                <div>
                  <p className="text-[15px] font-semibold text-ink">
                    {item.quantity} × {item.mealName}
                  </p>
                  {item.extras.length > 0 ? (
                    <p className="text-[13px] leading-[18px] text-ink-muted">
                      {item.extras
                        .map((e) =>
                          e.quantity > 1 ? `${e.quantity} × ${e.displayName}` : e.displayName,
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 text-[15px] tabular-nums">
                  {formatGhs(item.lineTotalGhs)}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-1 border-t border-line pt-3 text-[15px]">
          <div className="flex justify-between">
            <dt className="text-ink-muted">Food</dt>
            <dd className="tabular-nums">{formatGhs(view.order.itemsSubtotalGhs)}</dd>
          </div>
          {view.order.fulfilment === "DELIVERY" ? (
            <div className="flex justify-between">
              <dt className="text-ink-muted">Delivery</dt>
              <dd className="tabular-nums">{formatGhs(view.order.deliveryFeeGhs)}</dd>
            </div>
          ) : null}
          <div className="mt-1 flex items-center justify-between rounded-xl bg-navy-50 px-3 py-3">
            <dt className="font-bold text-navy">Total to cover</dt>
            <dd>
              <Price value={view.order.totalGhs} size="detail" />
            </dd>
          </div>
        </dl>
      </Card>

      <Card className="flex flex-col gap-3 rounded-2xl border-line p-4 shadow-card sm:p-5">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Your details</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            Optional — add details for your receipt or so {requester} can thank you.
          </p>
        </div>
        {me.data ? (
          <p className="text-[15px] text-ink-muted">
            You&apos;re signed in as {me.data.firstName}. We&apos;ll use your account details unless
            you change them below.
          </p>
        ) : (
          <p className="text-[15px] text-ink-muted">
            All optional. You don&apos;t need an account to pay.
          </p>
        )}
        <FormField
          label="Your name"
          hint="(optional)"
          help={`Shown to ${requester} so they know who to thank.`}
        >
          {(c) => (
            <Input
              {...c}
              value={name}
              maxLength={80}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </FormField>
        <FormField label="Email for your receipt" hint="(optional)" error={errors.email}>
          {(c) => (
            <Input
              {...c}
              type="email"
              value={email}
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Phone"
          hint="(optional)"
          help="Only used to reach you if the payment has to be refunded."
          error={errors.phone}
        >
          {(c) => <PhoneInput {...c} value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </FormField>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <NetworkButton
          size="lg"
          fullWidth
          onClick={submit}
          loading={pay.isPending}
          loadingLabel="Opening Paystack…"
        >
          Pay {formatGhs(view.order.totalGhs)}
        </NetworkButton>
        <p className="flex items-start justify-center gap-2 text-center text-[12px] leading-[18px] text-ink-muted">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-navy" aria-hidden />
          <span>
            You pay the vendor securely through Paystack. If the vendor can&apos;t take the order,
            you are refunded automatically.
          </span>
        </p>
      </Card>
    </div>
  );
}
