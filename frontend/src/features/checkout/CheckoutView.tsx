"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bike, Check, HandCoins, ShieldCheck, Store, Users, Wallet } from "lucide-react";
import { Price } from "@/components/shared/Price";
import { DealPrice } from "@/components/shared/DealPrice";
import { buttonVariants, Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Cloche } from "@/components/ui/Cloche";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useMe } from "@/features/auth/hooks";
import { useAddresses, useSaveAddress } from "@/features/account/hooks";
import {
  CartSourceContext,
  useCart,
  useCartSource,
  useCartVendor,
  useQuote,
} from "@/features/cart/hooks";
import { useBuyNowStore, useCartStore } from "@/features/cart/store";
import { CommunityLimitActions } from "@/features/community/CommunityLimitActions";
import { rememberLastOrder, useCreateOrder, type CreateOrderBody } from "@/features/orders/hooks";
import { markOrdered } from "@/lib/pwa/install";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { OrderDto, PaymentMode } from "@/lib/api/types/order";
import { useConfig, useSetting } from "@/lib/config/ConfigProvider";
import { formatGhs } from "@/lib/format/money";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { mealHref } from "@/lib/routes";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Errors = Partial<
  Record<"zone" | "area" | "recipientPhone" | "note" | "story" | "payForMe", string>
>;

// Errors raised by POST /orders after the order row exists (the payment page could not be opened).
const ORDER_SAVED_KEYS = new Set([
  "payment_provider_error",
  "payments_unavailable",
  "order_not_payable",
]);

const NEW = "new";

function phoneFieldError(value: string, required: boolean): string | undefined {
  if (!value.trim()) {
    return required
      ? "A phone number is needed so the vendor or delivery guy can reach you."
      : undefined;
  }
  const parsed = parseGhanaPhone(value);
  return parsed.ok ? undefined : phoneProblemMessage(parsed.problem);
}

function Section({
  step,
  title,
  children,
}: {
  step: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={`step-${step}`}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card md:p-5"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-navy-50 text-[14px] font-bold text-navy"
        >
          {step}
        </span>
        <h2 id={`step-${step}`} className="text-[18px] leading-6 font-bold text-navy">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

const MODES: PaymentMode[] = ["SELF", "PAY_FOR_ME", "COMMUNITY"];

/**
 * `/checkout` checks out the cart. `/checkout?buy=now&mode=…` checks out the one meal chosen with a buy button on a meal
 * (kept in its own store, so the cart is untouched), with that payment option already picked.
 */
export function CheckoutView() {
  const params = useSearchParams();
  const buyNow = params.get("buy") === "now";
  const asked = params.get("mode") as PaymentMode | null;
  const initialMode = asked && MODES.includes(asked) ? asked : "SELF";

  useEffect(() => {
    if (buyNow) void useBuyNowStore.persist.rehydrate();
  }, [buyNow]);

  return (
    <CartSourceContext.Provider value={buyNow ? useBuyNowStore : useCartStore}>
      <CheckoutForm
        key={buyNow ? "buy-now" : "cart"}
        initialMode={initialMode}
        preselectedMode={buyNow && Boolean(asked)}
      />
    </CartSourceContext.Provider>
  );
}

function CheckoutForm({
  initialMode,
  preselectedMode,
}: {
  initialMode: PaymentMode;
  preselectedMode: boolean;
}) {
  const router = useRouter();
  const source = useCartSource();
  const me = useMe();
  const config = useConfig();
  const communityEnabled = useSetting("community.enabled", true);
  const dealsEnabled = useSetting("deals.enabled", false);
  const cart = useCart();
  const {
    quote,
    isChecking,
    error: quoteError,
    body: quoteBody,
    refetch: refetchQuote,
  } = useQuote({ fresh: true });
  const vendorQuery = useCartVendor(cart.vendorSlug);
  const delivery = cart.fulfilment === "DELIVERY";
  const addresses = useAddresses(delivery);
  const saveAddress = useSaveAddress();
  const createOrder = useCreateOrder();

  const [addressChoice, setAddressChoice] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState({
    label: "",
    area: "",
    landmark: "",
    save: true,
  });
  const [recipientPhone, setRecipientPhone] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<PaymentMode>(
    initialMode === "COMMUNITY" && !communityEnabled ? "SELF" : initialMode,
  );
  const [changingPayMode, setChangingPayMode] = useState(!preselectedMode);
  const [payForMe, setPayForMe] = useState({ displayName: "", message: "" });
  const [story, setStory] = useState("");
  const [showName, setShowName] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [optionSelectionError, setOptionSelectionError] = useState<{
    mealId: string;
    extraId: string;
    message: string;
  } | null>(null);
  const [communityLimitError, setCommunityLimitError] = useState<{
    message: string;
    details: ApiError["details"];
  } | null>(null);
  const [communitySuccess, setCommunitySuccess] = useState<OrderDto | null>(null);
  const [leaving, setLeaving] = useState<null | "paystack" | "link">(null);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const submitting = useRef(false);
  const savedAddress = useRef<{ signature: string; id: string } | null>(null);
  const communitySuccessRef = useRef<HTMLElement>(null);
  const checkoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!communitySuccess) return;
    const frame = window.requestAnimationFrame(() => {
      communitySuccessRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [communitySuccess]);

  useEffect(() => {
    if (validationAttempt === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const firstError = Array.from(
        checkoutRef.current?.querySelectorAll<HTMLElement>("[data-form-field-error]") ?? [],
      ).find((element) => element.getClientRects().length > 0);
      firstError?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [validationAttempt]);

  if (leaving) {
    const label =
      leaving === "paystack" ? "Taking you to Paystack…" : "Getting your YƐ Mi CHOO…! link ready…";
    return <Cloche label={label} size="lg" className="my-16" />;
  }

  if (communitySuccess) {
    const communityUrl = communitySuccess.community
      ? `/community/${communitySuccess.community.id}`
      : "/community";
    return (
      <section
        ref={communitySuccessRef}
        aria-labelledby="community-success-title"
        className="mx-auto flex w-full max-w-xl scroll-mt-20 flex-col gap-5 py-5"
      >
        <Card className="relative isolate flex flex-col gap-5 overflow-hidden border-success/20 bg-gradient-to-br from-success-50 via-surface to-gold-100/50 p-5 shadow-raised sm:p-7">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-16 -right-10 -z-10 size-48 rounded-full bg-success/10 blur-2xl"
          />
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-success text-white shadow-card">
              <Check size={28} strokeWidth={2.25} aria-hidden />
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-success uppercase">
                Posted successfully
              </p>
              <h1
                id="community-success-title"
                className="text-[24px] leading-8 font-extrabold tracking-[-0.02em] text-navy sm:text-[28px]"
              >
                Your meal request is live in the Community 🎉
              </h1>
              <p className="text-[14px] leading-5 text-ink-muted">
                Your request is now visible in the community feed.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface/90 p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] leading-4 font-semibold text-ink-muted">Your request</p>
                <p className="mt-1 text-[15px] leading-5 font-bold text-navy">
                  {communitySuccess.items
                    .map((item) => `${item.quantity} × ${item.mealName}`)
                    .join(", ")}
                </p>
                <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
                  {communitySuccess.vendor.name}
                </p>
              </div>
              <Price value={communitySuccess.totalGhs} size="detail" />
            </div>
            <p className="border-t border-line pt-3 text-[13px] leading-[18px] text-ink-muted">
              People can find your request in Community and choose whether to help cover this meal.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <a
              href={communityUrl}
              className={cn(
                buttonVariants({ size: "lg", fullWidth: true }),
                "h-auto min-h-13 flex-1 px-5 py-3 text-center whitespace-normal",
              )}
            >
              View in Community
            </a>
            <a
              href={`/orders/${communitySuccess.id}?editCommunity=1`}
              className={cn(
                buttonVariants({ size: "lg", variant: "outline", fullWidth: true }),
                "h-auto min-h-13 flex-1 bg-surface px-5 py-3 text-center whitespace-normal",
              )}
            >
              Edit
            </a>
          </div>
        </Card>
      </section>
    );
  }

  if (!cart.hydrated) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <EmptyState
        headingLevel={1}
        title="Nothing to check out yet"
        description="Add a meal to your order first."
        action={
          <Button asChild>
            <Link href={"/explore" as Route}>Explore meals</Link>
          </Button>
        }
      />
    );
  }

  const store = source.getState;
  const vendor = vendorQuery.data?.vendor;
  const zones = vendorQuery.data?.zones ?? [];
  const canPickup = vendor?.pickupEnabled ?? true;
  const canDeliver = vendor?.deliveryEnabled ?? false;
  const saved = addresses.data ?? [];
  const chosenAddress = addressChoice ?? saved.find((a) => a.isDefault)?.id ?? saved[0]?.id ?? NEW;
  const phoneValue = recipientPhone ?? (me.data?.phone ? formatPhone(me.data.phone) : "");
  const paymentsOff = config?.payments.available === false;
  const selfBlocked = mode === "SELF" && paymentsOff;
  const deliveryNeedsValidation =
    delivery &&
    (!cart.deliveryZoneId ||
      (chosenAddress === NEW && !newAddress.area.trim()) ||
      Boolean(phoneFieldError(phoneValue, true)));
  const pending = createOrder.isPending || saveAddress.isPending;
  const blocked = !quote || !quote.canOrder || isChecking || selfBlocked || pending;

  function updateExistingError(field: keyof Errors, message?: string) {
    setErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  function validate(): Errors {
    const next: Errors = {};
    if (delivery && !cart.deliveryZoneId) next.zone = "Choose a delivery area.";
    if (delivery && chosenAddress === NEW && !newAddress.area.trim())
      next.area = "Enter the area to deliver to.";
    const recipientPhoneError = phoneFieldError(phoneValue, delivery);
    if (recipientPhoneError) next.recipientPhone = recipientPhoneError;
    if (note.length > 500) next.note = "Keep the note under 500 characters.";
    if (mode === "COMMUNITY" && story.length > 300)
      next.story = "Keep the story under 300 characters.";
    if (
      mode === "PAY_FOR_ME" &&
      (payForMe.message.length > 200 || payForMe.displayName.length > 60)
    ) {
      next.payForMe = "Keep the name under 60 and the message under 200 characters.";
    }
    return next;
  }

  async function submit() {
    if (submitting.current || pending) return;
    const found = validate();
    setErrors(found);
    setFormError(null);
    setOptionSelectionError(null);
    setCommunityLimitError(null);
    if (Object.keys(found).length > 0) {
      setValidationAttempt((attempt) => attempt + 1);
      return;
    }
    if (blocked) return;
    submitting.current = true;

    try {
      let addressId: string | null = null;
      let deliveryDetails: CreateOrderBody["delivery"] = null;
      if (delivery) {
        if (chosenAddress !== NEW) {
          addressId = chosenAddress;
        } else if (newAddress.save) {
          const input = {
            label: newAddress.label.trim() || "Home",
            area: newAddress.area.trim(),
            landmark: newAddress.landmark.trim() || null,
            recipientPhone: null,
            isDefault: saved.length === 0,
          };
          const signature = JSON.stringify(input);
          if (savedAddress.current?.signature === signature) {
            addressId = savedAddress.current.id;
          } else {
            const created = await saveAddress.mutateAsync({ input });
            addressId = created.id;
            savedAddress.current = { signature, id: created.id };
          }
        } else {
          deliveryDetails = {
            area: newAddress.area.trim(),
            landmark: newAddress.landmark.trim() || null,
          };
        }
      }
      const parsedPhone = parseGhanaPhone(phoneValue);
      const firstName = me.data?.firstName ?? null;
      const body: CreateOrderBody = {
        ...quoteBody,
        paymentMode: mode,
        addressId,
        delivery: deliveryDetails,
        recipientPhone: parsedPhone.ok ? parsedPhone.e164 : null,
        note: note.trim() || null,
        ...(mode === "PAY_FOR_ME"
          ? {
              payForMe: {
                displayName: payForMe.displayName.trim() || null,
                message: payForMe.message.trim() || null,
              },
            }
          : {}),
        ...(mode === "COMMUNITY"
          ? {
              community: {
                displayName: showName ? (me.data?.communityDisplayName ?? firstName) : null,
                story: story.trim() || null,
              },
            }
          : {}),
      };

      const result = await createOrder.mutateAsync(body);
      markOrdered();
      store().clear();
      if (mode === "SELF") {
        rememberLastOrder(result.order.id);
        if (result.payment?.authorizationUrl) {
          setLeaving("paystack");
          window.location.assign(result.payment.authorizationUrl);
          return;
        }
        router.replace(`/orders/${result.order.id}` as Route);
        return;
      }
      if (mode === "COMMUNITY") {
        setCommunitySuccess(result.order);
        return;
      }
      setLeaving("link");
      router.replace(`/orders/${result.order.id}?share=1` as Route);
    } catch (error) {
      submitting.current = false;
      if (
        error instanceof ApiError &&
        (error.key === "deal_changed" || error.key === "stock_changed")
      ) {
        await refetchQuote();
        setFormError(error.message);
        return;
      }
      if (error instanceof ApiError && mode === "SELF" && ORDER_SAVED_KEYS.has(error.key)) {
        // The order exists; only the payment page failed. Never let the customer create it twice.
        store().clear();
        toast.info(`${error.message} Your order is saved: open it from Orders to pay.`);
        router.replace("/orders" as Route);
        return;
      }
      if (error instanceof ApiError) {
        const fieldErrors: Errors = {};
        for (const d of error.details) {
          if (d.field === "recipientPhone") fieldErrors.recipientPhone = d.message;
          else if (d.field === "deliveryZoneId" || d.field === "delivery.zoneId")
            fieldErrors.zone = d.message;
          else if (d.field === "delivery" || d.field?.startsWith("delivery."))
            fieldErrors.area = d.message;
          else if (d.field === "note") fieldErrors.note = d.message;
        }
        setErrors(fieldErrors);
        if (Object.keys(fieldErrors).length > 0) {
          setValidationAttempt((attempt) => attempt + 1);
        }
        const optionDetail = error.details.find(
          (detail) =>
            detail.field === "optionId" || /(?:extras\[\d+\]\.)?optionId$/.test(detail.field ?? ""),
        );
        if (optionDetail) {
          const indexes = optionDetail.field?.match(/items\[(\d+)\]\.extras\[(\d+)\]/);
          const itemIndex = Number(indexes?.[1] ?? 0);
          const extraIndex = Number(indexes?.[2] ?? 0);
          const extra = quoteBody.items[itemIndex]?.extras[extraIndex];
          const mealId = quoteBody.items[itemIndex]?.mealId;
          if (extra && mealId) {
            setOptionSelectionError({
              mealId,
              extraId: extra.extraId,
              message: optionDetail.message,
            });
          }
        }
      }
      if (
        mode === "COMMUNITY" &&
        error instanceof ApiError &&
        error.key === "community_limit_reached"
      ) {
        setCommunityLimitError({ message: error.message, details: error.details });
      } else if (!(error instanceof ApiError) || error.key !== "validation_failed") {
        setFormError(errorMessage(error));
      }
    }
  }

  const ctaLabel =
    mode === "SELF"
      ? quote
        ? `Pay ${formatGhs(quote.totalGhs)}`
        : "Pay"
      : mode === "PAY_FOR_ME"
        ? "Create Pay for Me link"
        : "Post to community";
  const checkoutIntro =
    mode === "SELF"
      ? {
          eyebrow: "SECURE CHECKOUT",
          title: "Your next good meal is close.",
          description: "Choose how to receive your order, add any helpful details, then review it.",
        }
      : mode === "PAY_FOR_ME"
        ? {
            eyebrow: "YƐ MI CHOO…!",
            title: "Let someone help you serve yourself.",
            description:
              "Set up your order and create a private link you can send to someone who can pay for it.",
          }
        : {
            eyebrow: "COMMUNITY REQUEST",
            title: "Let your community lend a hand.",
            description:
              "Set up your meal request and share it with the ChooLink community for support.",
          };
  const pendingLabel =
    mode === "SELF"
      ? "Placing your order…"
      : mode === "PAY_FOR_ME"
        ? "Getting your YƐ Mi CHOO…! link ready…"
        : "Posting…";

  const itemCount = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const summary = (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-bold text-navy">{cart.vendorName}</p>
          <p className="text-[12px] leading-4 text-ink-muted">
            {itemCount} {itemCount === 1 ? "item" : "items"}
          </p>
        </div>
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
          <Store size={18} strokeWidth={1.8} aria-hidden />
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {cart.lines.map((line, index) => {
          const stockProblems =
            quote?.problems.filter(
              (problem) => problem.code === "INSUFFICIENT_STOCK" && problem.mealId === line.mealId,
            ) ?? [];
          return (
            <li key={line.lineId} className="flex justify-between gap-3 text-[15px]">
              <span className="min-w-0">
                <span className="font-semibold text-ink">
                  {line.quantity} × {line.name}
                </span>
                {line.extras.length > 0 ? (
                  <span className="block text-[13px] leading-[18px] text-ink-muted">
                    {line.extras
                      .map((e) =>
                        e.quantity > 1
                          ? `${e.quantity} × ${e.displayName ?? e.name}`
                          : (e.displayName ?? e.name),
                      )
                      .join(", ")}
                  </span>
                ) : null}
                {stockProblems.map((problem, problemIndex) => (
                  <span
                    key={`${problem.code}-${problemIndex}`}
                    role="alert"
                    className="mt-1 block text-[13px] leading-[18px] font-semibold text-danger"
                  >
                    {problem.message}
                  </span>
                ))}
                {dealsEnabled && quote?.lines[index]?.deal ? (
                  <DealPrice
                    priceGhs={quote.lines[index].unitPriceGhs}
                    deal={quote.lines[index].deal}
                    size="inline"
                    className="mt-1"
                  />
                ) : null}
                {dealsEnabled && quote?.lines[index]?.dealNote ? (
                  <span className="mt-1 block rounded-md bg-warning-50 px-2 py-1 text-[12px] leading-4 font-medium text-warning">
                    {quote.lines[index].dealNote}
                  </span>
                ) : null}
              </span>
              {quote?.lines[index] ? (
                <span className="shrink-0 tabular-nums">
                  {formatGhs(quote.lines[index].lineTotalGhs)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {quote ? (
        <dl className="flex flex-col gap-1 border-t border-line pt-3 text-[15px]">
          <div className="flex justify-between">
            <dt className="text-ink-muted">Food</dt>
            <dd className="tabular-nums">{formatGhs(quote.itemsSubtotalGhs)}</dd>
          </div>
          {delivery ? (
            <div className="flex justify-between">
              <dt className="text-ink-muted">
                Delivery{quote.deliveryZone ? ` · ${quote.deliveryZone.name}` : ""}
              </dt>
              <dd className="tabular-nums">{formatGhs(quote.deliveryFeeGhs)}</dd>
            </div>
          ) : null}
          <div className="mt-1 flex items-center justify-between rounded-xl bg-navy-50 px-3 py-3">
            <dt className="font-bold text-navy">
              {mode === "SELF" ? "Total to pay" : "Meal total"}
            </dt>
            <dd>
              <Price value={quote.totalGhs} size="detail" />
            </dd>
          </div>
        </dl>
      ) : (
        <p role="status" className="rounded-lg bg-navy-50 px-3 py-2 font-semibold text-navy">
          {delivery && !cart.deliveryZoneId
            ? "Choose a delivery area to see your total."
            : "Checking meal availability…"}
        </p>
      )}
      {/* two problems can share a message, so the key is the position */}
      {quote?.problems
        .filter((problem) => problem.code !== "INSUFFICIENT_STOCK" || !problem.mealId)
        .map((p, i) => (
          <FormAlert key={`${p.code}-${i}`}>{p.message}</FormAlert>
        ))}
      {quoteError ? <FormAlert>{errorMessage(quoteError)}</FormAlert> : null}
    </div>
  );

  const selectedModeMeta =
    mode === "SELF"
      ? {
          label: "I'll pay",
          description: "Pay now with Mobile Money or card",
          Icon: Wallet,
        }
      : mode === "PAY_FOR_ME"
        ? {
            label: "Pay for Me",
            description: "YƐ Mi CHOO…! · Tua Ma Mi — share a link and someone else pays",
            Icon: HandCoins,
          }
        : {
            label: "Ask the community",
            description: "Post your request publicly; one kind person can cover it",
            Icon: Users,
          };

  return (
    <div ref={checkoutRef} className="mx-auto flex w-full max-w-[1080px] flex-col gap-4 md:gap-5">
      <header className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy-deep via-brand-navy to-brand-navy-mid px-4 py-3.5 text-white shadow-card sm:px-7 sm:py-5 md:px-8 md:py-6">
        <div
          aria-hidden
          className="animate-hero-float-slow pointer-events-none absolute -top-24 -right-14 size-64 rounded-full border border-white/10"
        />
        <div
          aria-hidden
          className="animate-hero-float pointer-events-none absolute -top-12 -right-3 hidden size-44 rounded-full border border-gold/20 sm:block"
        />
        <div className="relative z-10 flex flex-col gap-2.5 sm:gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="mb-1.5 hidden items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-[11px] leading-4 font-bold tracking-[0.12em] text-gold sm:inline-flex">
              {mode === "SELF" ? (
                <ShieldCheck size={14} aria-hidden />
              ) : (
                <HandCoins size={14} aria-hidden />
              )}
              {checkoutIntro.eyebrow}
            </p>
            <h1 className="text-[19px] leading-6 font-extrabold tracking-[-0.025em] text-white sm:text-[26px] sm:leading-8 md:text-[30px] md:leading-9">
              {checkoutIntro.title}
            </h1>
            <p className="mt-1.5 hidden max-w-xl text-[14px] leading-5 text-white/75 sm:block sm:text-[15px] sm:leading-6">
              {checkoutIntro.description}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] leading-4 font-semibold text-white/80">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 sm:px-3 sm:py-1.5">
              <Check size={13} className="text-gold" aria-hidden />
              {cart.vendorName}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 sm:px-3 sm:py-1.5">
              {itemCount} {itemCount === 1 ? "meal" : "meals"}
            </span>
          </div>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_360px] md:items-start">
        <div className="flex flex-col gap-4">
          <Section step={1} title="Pickup or delivery">
            <RadioCardGroup
              label="Pickup or delivery"
              columns={2}
              value={cart.fulfilment ?? "PICKUP"}
              onValueChange={(value) => {
                const fulfilment = value as "PICKUP" | "DELIVERY";
                store().setFulfilment(fulfilment);
                if (fulfilment === "PICKUP") {
                  updateExistingError("zone");
                  updateExistingError("area");
                  updateExistingError("recipientPhone", phoneFieldError(phoneValue, false));
                }
              }}
              options={[
                {
                  value: "PICKUP",
                  label: "Pickup",
                  description: canPickup
                    ? `Collect from ${cart.vendorName}`
                    : "This vendor does not offer pickup",
                  icon: <Store size={20} strokeWidth={1.75} aria-hidden />,
                  disabled: !canPickup,
                },
                {
                  value: "DELIVERY",
                  label: "Delivery",
                  description: canDeliver
                    ? "Fee depends on your area"
                    : "This vendor does not deliver",
                  icon: <Bike size={20} strokeWidth={1.75} aria-hidden />,
                  disabled: !canDeliver,
                },
              ]}
            />
            {!delivery && vendor?.pickupInstructions ? (
              <p className="text-[13px] leading-[18px] text-ink-muted">
                Pickup: {vendor.pickupInstructions}
              </p>
            ) : null}
          </Section>

          <Section step={2} title="Details">
            {delivery ? (
              <>
                <FormField
                  label="Delivery zone"
                  help="Places this vendor delivers to. Pick the one closest to you."
                  error={errors.zone}
                >
                  {(control) => (
                    <Select
                      {...control}
                      value={cart.deliveryZoneId ?? undefined}
                      onValueChange={(value) => {
                        store().setDeliveryZone(value);
                        updateExistingError("zone");
                      }}
                      placeholder="Choose where to deliver"
                      options={zones.map((z) => ({
                        value: z.id,
                        label: `${z.name} · ${formatGhs(z.feeGhs)}${z.minOrderGhs !== "0.00" ? ` · min ${formatGhs(z.minOrderGhs)}` : ""}`,
                      }))}
                    />
                  )}
                </FormField>

                {saved.length > 0 ? (
                  <RadioCardGroup
                    label="Delivery address"
                    value={chosenAddress}
                    onValueChange={(value) => {
                      setAddressChoice(value);
                      if (value !== NEW) updateExistingError("area");
                    }}
                    options={[
                      ...saved.map((a) => ({
                        value: a.id,
                        label: a.label,
                        description: [a.area, a.landmark].filter(Boolean).join(", "),
                      })),
                      { value: NEW, label: "A new address" },
                    ]}
                  />
                ) : null}

                {chosenAddress === NEW ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Area" error={errors.area} required>
                      {(control) => (
                        <Input
                          {...control}
                          value={newAddress.area}
                          maxLength={100}
                          placeholder="E.g, New town"
                          onChange={(e) => {
                            const area = e.target.value;
                            setNewAddress((a) => ({ ...a, area }));
                            updateExistingError(
                              "area",
                              area.trim() ? undefined : "Enter the area to deliver to.",
                            );
                          }}
                        />
                      )}
                    </FormField>
                    <FormField label="Landmark" hint="(optional)" className="sm:col-span-2">
                      {(control) => (
                        <Input
                          {...control}
                          value={newAddress.landmark}
                          maxLength={150}
                          placeholder="Near the blue gate opposite the pharmacy"
                          onChange={(e) =>
                            setNewAddress((a) => ({ ...a, landmark: e.target.value }))
                          }
                        />
                      )}
                    </FormField>
                    <Checkbox
                      className="sm:col-span-2"
                      checked={newAddress.save}
                      onCheckedChange={(save) => setNewAddress((a) => ({ ...a, save }))}
                    >
                      Save this address for next time
                    </Checkbox>
                    {newAddress.save ? (
                      <FormField
                        label="Save this address as (optional)"
                        help="Give it a name so you can pick it quickly next time."
                        className="sm:col-span-2"
                      >
                        {(control) => (
                          <Input
                            {...control}
                            value={newAddress.label}
                            maxLength={40}
                            placeholder="e.g. Home, Office, Hostel"
                            onChange={(e) =>
                              setNewAddress((a) => ({ ...a, label: e.target.value }))
                            }
                          />
                        )}
                      </FormField>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}

            <FormField
              label={delivery ? "Phone for the delivery guy" : "Phone for the vendor"}
              help="We use your account number unless you change it."
              error={errors.recipientPhone}
              required={delivery}
            >
              {(control) => (
                <PhoneInput
                  {...control}
                  value={phoneValue}
                  onChange={(e) => {
                    const value = e.target.value;
                    setRecipientPhone(value);
                    updateExistingError("recipientPhone", phoneFieldError(value, delivery));
                  }}
                />
              )}
            </FormField>
            <FormField label="Note for the vendor" hint="(optional)" error={errors.note}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  maxLength={500}
                  value={note}
                  placeholder="No pepper, please."
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </FormField>
          </Section>

          <Section step={3} title="Who pays?">
            {changingPayMode ? (
              <RadioCardGroup
                label="Who pays"
                value={mode}
                onValueChange={(value) => setMode(value as PaymentMode)}
                options={[
                  {
                    value: "SELF",
                    label: "I'll pay",
                    description: "Pay now with Mobile Money or card",
                    icon: <Wallet size={20} strokeWidth={1.75} aria-hidden />,
                  },
                  {
                    value: "PAY_FOR_ME",
                    label: "Pay for Me",
                    description: "YƐ Mi CHOO…! · Tua Ma Mi: share a link and someone else pays",
                    icon: <HandCoins size={20} strokeWidth={1.75} aria-hidden />,
                  },
                  ...(communityEnabled
                    ? [
                        {
                          value: "COMMUNITY",
                          label: "Ask the community",
                          description: "Post your request publicly; one kind person can cover it",
                          icon: <Users size={20} strokeWidth={1.75} aria-hidden />,
                        },
                      ]
                    : []),
                ]}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-start gap-3 rounded-xl border border-navy bg-navy-50 p-4">
                  <selectedModeMeta.Icon
                    size={20}
                    strokeWidth={1.75}
                    aria-hidden
                    className="mt-0.5 shrink-0 text-navy"
                  />
                  <div className="flex flex-1 flex-col">
                    <span className="text-[15px] leading-5 font-semibold text-navy">
                      {selectedModeMeta.label}
                    </span>
                    <span className="text-[13px] leading-[18px] font-medium text-ink-muted">
                      {selectedModeMeta.description}
                    </span>
                  </div>
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-navy text-white dark:bg-gold dark:text-brand-navy-deep"
                  >
                    <Check size={14} strokeWidth={3} />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setChangingPayMode(true)}
                  className="w-fit rounded-md px-1 py-0.5 text-[12px] leading-4 font-semibold text-ink-muted underline decoration-line underline-offset-4 transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  Change payment option
                </button>
              </div>
            )}
            {selfBlocked ? (
              <FormAlert tone="info">
                Online payment is switched off right now. You can still use Pay for Me, or try again
                later.
              </FormAlert>
            ) : null}
            {mode === "PAY_FOR_ME" ? (
              <div className="grid gap-3">
                <FormField
                  label="Your name on the link"
                  hint="(optional)"
                  help="Shown to the person who pays. Your phone number is never shown."
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={payForMe.displayName}
                      maxLength={60}
                      placeholder={me.data?.firstName ?? ""}
                      onChange={(e) => setPayForMe((p) => ({ ...p, displayName: e.target.value }))}
                    />
                  )}
                </FormField>
                <FormField label="Message" hint="(optional)" error={errors.payForMe}>
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={2}
                      maxLength={200}
                      value={payForMe.message}
                      placeholder="Please help me with lunch today!"
                      onChange={(e) => setPayForMe((p) => ({ ...p, message: e.target.value }))}
                    />
                  )}
                </FormField>
              </div>
            ) : null}
            {mode === "COMMUNITY" ? (
              <div className="grid gap-3">
                <FormAlert tone="info">
                  Your request will be public on ChooLink: anyone can see the meal, the vendor and
                  your story, and one person can choose to pay for it. Your phone number and address
                  are never shown.
                </FormAlert>
                <FormField label="Your story" hint="(optional)" error={errors.story}>
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={3}
                      maxLength={300}
                      value={story}
                      placeholder="A short line about why this meal would help today."
                      onChange={(e) => setStory(e.target.value)}
                    />
                  )}
                </FormField>
                <Checkbox
                  checked={showName}
                  onCheckedChange={setShowName}
                  description={
                    showName
                      ? `Shown as ${me.data?.communityDisplayName ?? me.data?.firstName ?? "your first name"}.`
                      : "Shown as “Someone”."
                  }
                >
                  Show my name on the request
                </Checkbox>
              </div>
            ) : null}
          </Section>
        </div>

        <aside aria-labelledby="step-4" className="flex flex-col gap-4 md:sticky md:top-24">
          <Card className="flex flex-col gap-4 rounded-2xl border-navy/10 p-4 shadow-card md:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="step-4" className="text-[18px] leading-6 font-bold text-navy">
                Review your order
              </h2>
              <span className="rounded-full bg-navy-50 px-2.5 py-1 text-[11px] leading-4 font-bold text-navy">
                FINAL STEP
              </span>
            </div>
            {summary}
            {formError || optionSelectionError ? (
              <FormAlert>
                {formError}
                {optionSelectionError ? (
                  <p className="mt-2">
                    <Link
                      href={
                        `${mealHref(optionSelectionError.mealId)}?chooseExtra=${encodeURIComponent(optionSelectionError.extraId)}` as Route
                      }
                      className="font-semibold underline underline-offset-4"
                    >
                      {optionSelectionError.message} Choose an available price
                    </Link>
                  </p>
                ) : null}
              </FormAlert>
            ) : null}
            {communityLimitError ? (
              <CommunityLimitActions
                message={communityLimitError.message}
                details={communityLimitError.details}
              />
            ) : null}
            <div className="hidden md:block">
              <NetworkButton
                size="lg"
                fullWidth
                onClick={submit}
                disabled={pending || (blocked && !deliveryNeedsValidation)}
                loading={createOrder.isPending || saveAddress.isPending}
                loadingLabel={pendingLabel}
              >
                {ctaLabel}
              </NetworkButton>
            </div>
            <p className="text-center text-[13px] leading-[18px] text-ink-muted">
              {mode === "SELF"
                ? "Your payment is processed securely by Paystack."
                : mode === "PAY_FOR_ME"
                  ? "You’ll get a private link to share. No payment is taken now."
                  : "Your request will be shared with the community. No payment is taken now."}
            </p>
          </Card>
        </aside>
      </div>

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur-sm md:hidden">
        <NetworkButton
          size="lg"
          fullWidth
          onClick={submit}
          disabled={pending || (blocked && !deliveryNeedsValidation)}
          loading={createOrder.isPending || saveAddress.isPending}
          loadingLabel={pendingLabel}
        >
          {ctaLabel}
        </NetworkButton>
      </div>
    </div>
  );
}
