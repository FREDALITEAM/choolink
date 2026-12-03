"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { SafeMarkdown } from "@/components/ui/SafeMarkdown";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { ApplyInput, PayoutMethod } from "@/lib/api/types/vendor";
import { useConfig } from "@/lib/config/ConfigProvider";
import { formatPhone, parseGhanaPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { PayoutFields, useProviders } from "../settings/PayoutFields";
import { useVendorRefundPolicy } from "../refund-policy/policy";

/** "GHA-123456789-0" as the person types; the API also accepts it without dashes. */
export function maskGhanaCard(raw: string): string {
  const digits = raw
    .toUpperCase()
    .replace(/^G?H?A?-?/, "")
    .replace(/\D/g, "")
    .slice(0, 10);
  if (!digits) return "GHA-".startsWith(raw.toUpperCase()) ? raw.toUpperCase() : "";
  return digits.length <= 9 ? `GHA-${digits}` : `GHA-${digits.slice(0, 9)}-${digits.slice(9)}`;
}

const schema = z
  .object({
    name: z.string().trim().min(2, "Enter your store name (at least 2 characters).").max(100),
    description: z.string().max(1000),
    phone: z
      .string()
      .refine((v) => parseGhanaPhone(v).ok, "Enter a Ghana phone number, like 024 123 4567."),
    email: z.union([z.literal(""), z.email("Enter a valid email or leave it empty.")]),
    region: z.string().min(1, "Choose your region."),
    town: z.string().trim().min(2, "Enter your town.").max(80),
    area: z.string().trim().min(2, "Enter your area or neighbourhood.").max(100),
    landmark: z.string().max(150),
    pickupEnabled: z.boolean(),
    deliveryEnabled: z.boolean(),
    avgPrepMinutes: z
      .string()
      .refine(
        (v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 240,
        "Enter 1 to 240 minutes.",
      ),
    ownerFullName: z.string().trim().min(3, "Enter your full name as on your Ghana Card.").max(120),
    ghanaCardNumber: z.string().regex(/^GHA-\d{9}-\d$/, "Enter the number like GHA-123456789-0."),
    businessRegistrationNumber: z.string().max(40),
    payoutLater: z.boolean(),
    method: z.enum(["MOBILE_MONEY", "BANK"]),
    bankCode: z.string(),
    accountNumber: z.string(),
    accountName: z.string(),
  })
  .superRefine((v, ctx) => {
    if (!v.pickupEnabled && !v.deliveryEnabled)
      ctx.addIssue({
        code: "custom",
        path: ["pickupEnabled"],
        message: "Offer pickup, delivery or both.",
      });
    if (v.payoutLater) return;
    if (!v.bankCode)
      ctx.addIssue({ code: "custom", path: ["bankCode"], message: "Choose the provider." });
    if (!/^\d{6,20}$/.test(v.accountNumber.replace(/[\s-]/g, "")))
      ctx.addIssue({
        code: "custom",
        path: ["accountNumber"],
        message: "Enter 6 to 20 digits (for Mobile Money, the wallet number like 0241234567).",
      });
    if (v.accountName.trim().length < 2)
      ctx.addIssue({
        code: "custom",
        path: ["accountName"],
        message: "Enter the name on the account.",
      });
  });
type Form = z.infer<typeof schema>;

const STEPS: { title: string; fields: FieldPath<Form>[] }[] = [
  {
    title: "Your business",
    fields: ["name", "description", "phone", "email", "region", "town", "area", "landmark"],
  },
  { title: "Service", fields: ["pickupEnabled", "deliveryEnabled", "avgPrepMinutes"] },
  {
    title: "Owner and verification",
    fields: ["ownerFullName", "ghanaCardNumber", "businessRegistrationNumber"],
  },
  {
    title: "Payout",
    fields: ["payoutLater", "method", "bankCode", "accountNumber", "accountName"],
  },
  { title: "Review and submit", fields: [] },
  { title: "Refund policy", fields: [] },
];

const STEP_HEADINGS = [
  "Tell us about your kitchen",
  "Choose how customers get their food",
  "Tell us who's behind the kitchen",
  "Choose where to receive payouts",
  "Review your application",
  "Read and accept the refund policy",
] as const;

/** The Ghana Card and account numbers stay out of the saved draft: it lives in this browser's storage. */
const DRAFT_KEY = "cl_vendor_apply_draft";
const PRIVATE: (keyof Form)[] = ["ghanaCardNumber", "accountNumber"];

function readDraft(): Partial<Form> & { step?: number } {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<Form> & { step?: number };
  } catch {
    return {};
  }
}

function Summary({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="flex flex-col gap-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-col">
          <dt className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</dt>
          <dd className="text-[15px] leading-[22px] break-words text-ink">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ApplyWizard({ ownerName, phone }: { ownerName: string; phone: string | null }) {
  const router = useRouter();
  const regions = useConfig()?.regions ?? [];
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const policy = useVendorRefundPolicy();

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    trigger,
    reset,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      description: "",
      phone: phone ? formatPhone(phone) : "",
      email: "",
      region: "",
      town: "",
      area: "",
      landmark: "",
      pickupEnabled: true,
      deliveryEnabled: false,
      avgPrepMinutes: "20",
      ownerFullName: ownerName,
      ghanaCardNumber: "",
      businessRegistrationNumber: "",
      payoutLater: false,
      method: "MOBILE_MONEY",
      bankCode: "",
      accountNumber: "",
      accountName: "",
    },
  });
  const values = useWatch({ control }) as Form;
  const { providers } = useProviders(values.method ?? "MOBILE_MONEY");

  // Restore a saved draft once, after mount (localStorage is not readable on the server).
  useEffect(() => {
    const { step: savedStep, ...draft } = readDraft();
    const timer = setTimeout(() => {
      if (Object.keys(draft).length > 0) {
        reset({ ...getValues(), ...draft });
        setStep(Math.min(Math.max(savedStep ?? 0, 0), STEPS.length - 1));
      }
      setRestored(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [reset, getValues]);

  useEffect(() => {
    if (!restored) return;
    try {
      const draft: Record<string, unknown> = { ...values, step };
      for (const key of PRIVATE) delete draft[key];
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Without storage the wizard still works; it just can't be resumed later.
    }
  }, [values, step, restored]);

  function goTo(next: number) {
    setStep(next);
    setFormError(null);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function next() {
    if (await trigger(STEPS[step].fields, { shouldFocus: true })) goTo(step + 1);
  }

  async function onSubmit(v: Form) {
    setFormError(null);
    if (!policy.data || !policyAccepted) {
      setStep(5);
      setPolicyError("Read and accept the current refund policy to submit your application.");
      return;
    }
    const parsed = parseGhanaPhone(v.phone);
    const body: ApplyInput = {
      name: v.name.trim(),
      description: v.description.trim() || null,
      phone: parsed.ok ? parsed.e164 : v.phone,
      email: v.email.trim() || null,
      region: v.region,
      town: v.town.trim(),
      area: v.area.trim(),
      landmark: v.landmark.trim() || null,
      pickupEnabled: v.pickupEnabled,
      deliveryEnabled: v.deliveryEnabled,
      avgPrepMinutes: Number(v.avgPrepMinutes),
      ownerFullName: v.ownerFullName.trim(),
      ghanaCardNumber: v.ghanaCardNumber,
      businessRegistrationNumber: v.businessRegistrationNumber.trim() || null,
      acceptRefundPolicy: true,
      refundPolicyVersion: policy.data.version,
      ...(v.payoutLater
        ? {}
        : {
            payout: {
              method: v.method,
              bankCode: v.bankCode,
              bankName: providers.find((p) => p.code === v.bankCode)?.name ?? v.bankCode,
              accountNumber: v.accountNumber.replace(/[\s-]/g, ""),
              accountName: v.accountName.trim(),
            },
          }),
    };
    try {
      await api.post("vendor/apply", { body });
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Nothing to clear.
      }
      toast.success("Application received. Set up your menu while ChooLink reviews it.");
      router.replace("/vendor" as Route);
      router.refresh();
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.key === "policy_version_outdated"
      ) {
        setPolicyAccepted(false);
        setPolicyError("The policy was updated, please read it again.");
        await policy.refetch();
        setStep(5);
        return;
      }
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.key === "refund_policy_not_accepted"
      ) {
        setPolicyAccepted(false);
        setStep(5);
        setPolicyError("Read and accept the current refund policy before submitting.");
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        router.replace("/vendor" as Route);
        router.refresh();
        return;
      }
      if (error instanceof ApiError && error.details.length > 0) {
        let first = -1;
        for (const detail of error.details) {
          const field = (detail.field ?? "").replace(/^payout\./, "") as keyof Form;
          const at = STEPS.findIndex((s) => s.fields.includes(field));
          if (at < 0) continue;
          setError(field, { type: "server", message: detail.message });
          if (first < 0 || at < first) first = at;
        }
        if (first >= 0) {
          goTo(first);
          return;
        }
      }
      setFormError(errorMessage(error));
    }
  }

  const current = STEPS[step];
  const provider = providers.find((p) => p.code === values.bankCode)?.name ?? "";

  return (
    <form
      noValidate
      onSubmit={(event) => {
        // Enter on an earlier step moves on instead of submitting the whole application.
        if (step < STEPS.length - 1) {
          event.preventDefault();
          void next();
          return;
        }
        void handleSubmit(onSubmit)(event);
      }}
      className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-5 shadow-raised sm:gap-6 sm:p-8"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] leading-4 font-bold tracking-[0.12em] text-gold-600 uppercase">
            Application progress
          </p>
          <span className="rounded-full bg-navy-50 px-3 py-1 text-[12px] leading-4 font-bold text-navy">
            Step {step + 1} of {STEPS.length}
          </span>
        </div>
        <p className="text-[14px] leading-5 font-semibold text-ink-muted">{current.title}</p>
        <div
          role="progressbar"
          aria-label="Application progress"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={step + 1}
          className="h-2 overflow-hidden rounded-full bg-navy-100"
        >
          <div
            className="h-full rounded-full bg-gold transition-[width]"
            style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
          />
        </div>
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-[26px] leading-[32px] font-extrabold tracking-[-0.025em] text-navy focus:outline-none sm:text-[30px] sm:leading-9"
        >
          {STEP_HEADINGS[step]}
        </h1>
      </div>

      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <Card className="flex flex-col gap-5 rounded-xl border-0 p-0 shadow-none sm:gap-6">
        {step === 0 ? (
          <>
            <FormField label="Store name" error={errors.name?.message} required>
              {(c) => (
                <Input
                  {...c}
                  maxLength={100}
                  placeholder="Auntie Ama's Kitchen"
                  {...register("name")}
                />
              )}
            </FormField>
            <FormField label="What you sell" hint="(optional)" error={errors.description?.message}>
              {(c) => (
                <Textarea
                  {...c}
                  rows={3}
                  maxLength={1000}
                  placeholder="Jollof, waakye and banku, made fresh every day."
                  {...register("description")}
                />
              )}
            </FormField>
            <FormField
              label="Store phone"
              help="Customers call this about their orders."
              error={errors.phone?.message}
              required
            >
              {(c) => <PhoneInput {...c} {...register("phone")} />}
            </FormField>
            <FormField label="Email" hint="(optional)" error={errors.email?.message}>
              {(c) => <Input {...c} type="email" autoComplete="email" {...register("email")} />}
            </FormField>
            <FormField label="Region" error={errors.region?.message} required>
              {(c) => (
                <Select
                  id={c.id}
                  placeholder="Choose your region"
                  value={values.region || undefined}
                  onValueChange={(region) => setValue("region", region, { shouldValidate: true })}
                  options={regions.map((r) => ({ value: r, label: r }))}
                />
              )}
            </FormField>
            <FormField label="Town" error={errors.town?.message} required>
              {(c) => <Input {...c} maxLength={80} placeholder="Odoben" {...register("town")} />}
            </FormField>
            <FormField label="Area" error={errors.area?.message} required>
              {(c) => <Input {...c} maxLength={100} placeholder="New town" {...register("area")} />}
            </FormField>
            <FormField label="Landmark" hint="(optional)" error={errors.landmark?.message}>
              {(c) => (
                <Input
                  {...c}
                  maxLength={150}
                  placeholder="Opposite the Zongo junction"
                  {...register("landmark")}
                />
              )}
            </FormField>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-[15px] font-semibold text-navy">
                How customers get their food
              </legend>
              <Checkbox
                checked={values.pickupEnabled}
                onCheckedChange={(checked) =>
                  setValue("pickupEnabled", checked, { shouldValidate: true })
                }
                description="Customers collect from your location."
              >
                Pickup
              </Checkbox>
              <Checkbox
                checked={values.deliveryEnabled}
                onCheckedChange={(checked) =>
                  setValue("deliveryEnabled", checked, { shouldValidate: true })
                }
                description="You deliver with your own delivery guy. You'll add zones and fees later."
              >
                Delivery
              </Checkbox>
              {errors.pickupEnabled?.message ? (
                <p role="alert" className="text-[13px] font-semibold text-danger">
                  {errors.pickupEnabled.message}
                </p>
              ) : null}
            </fieldset>
            <FormField
              label="Average preparation time (minutes)"
              error={errors.avgPrepMinutes?.message}
              required
            >
              {(c) => (
                <Input
                  {...c}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={240}
                  step={1}
                  className="max-w-32"
                  {...register("avgPrepMinutes")}
                />
              )}
            </FormField>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <FormField
              label="Your full name"
              help="As it appears on your Ghana Card."
              error={errors.ownerFullName?.message}
              required
            >
              {(c) => <Input {...c} autoComplete="name" {...register("ownerFullName")} />}
            </FormField>
            <FormField
              label="Ghana Card number"
              help="Only ChooLink's review team sees it. We keep the last 4 digits on your profile."
              error={errors.ghanaCardNumber?.message}
              required
            >
              {(c) => {
                const field = register("ghanaCardNumber");
                return (
                  <Input
                    {...c}
                    {...field}
                    autoComplete="off"
                    autoCapitalize="characters"
                    inputMode="text"
                    placeholder="GHA-123456789-0"
                    maxLength={15}
                    onChange={(event) => {
                      event.target.value = maskGhanaCard(event.target.value);
                      void field.onChange(event);
                    }}
                  />
                );
              }}
            </FormField>
            <FormField
              label="Business registration number"
              hint="(optional)"
              error={errors.businessRegistrationNumber?.message}
            >
              {(c) => <Input {...c} maxLength={40} {...register("businessRegistrationNumber")} />}
            </FormField>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <p className="text-[15px] leading-[22px] text-ink">
              Paystack pays your share of each order straight to this account, normally the next
              working day.
            </p>
            <Checkbox
              checked={values.payoutLater}
              onCheckedChange={(checked) => setValue("payoutLater", checked)}
              description="Customers can only order once a payout account is active."
            >
              I&apos;ll add this later
            </Checkbox>
            {values.payoutLater ? null : (
              <PayoutFields
                values={{
                  method: values.method,
                  bankCode: values.bankCode,
                  accountNumber: values.accountNumber,
                  accountName: values.accountName,
                }}
                errors={{
                  bankCode: errors.bankCode?.message,
                  accountNumber: errors.accountNumber?.message,
                  accountName: errors.accountName?.message,
                }}
                onChange={(change) => {
                  if (change.method) setValue("method", change.method as PayoutMethod);
                  if (change.bankCode !== undefined)
                    setValue("bankCode", change.bankCode, {
                      shouldValidate: Boolean(change.bankCode),
                    });
                }}
                accountNumberInput={register("accountNumber")}
                accountNameInput={register("accountName")}
              />
            )}
          </>
        ) : null}

        {step === 4 ? (
          <div className="flex flex-col gap-5">
            {[
              {
                at: 0,
                rows: [
                  ["Store name", values.name],
                  ["Phone", values.phone],
                  ["Email", values.email],
                  [
                    "Location",
                    [values.area, values.town, values.region].filter(Boolean).join(", "),
                  ],
                  ["Landmark", values.landmark],
                ] as [string, string][],
              },
              {
                at: 1,
                rows: [
                  [
                    "Service",
                    [values.pickupEnabled && "Pickup", values.deliveryEnabled && "Delivery"]
                      .filter(Boolean)
                      .join(" and "),
                  ],
                  ["Average preparation", `${values.avgPrepMinutes} minutes`],
                ] as [string, string][],
              },
              {
                at: 2,
                rows: [
                  ["Owner", values.ownerFullName],
                  [
                    "Ghana Card",
                    values.ghanaCardNumber ? `GHA-•••••${values.ghanaCardNumber.slice(-6)}` : "",
                  ],
                  ["Business registration", values.businessRegistrationNumber],
                ] as [string, string][],
              },
              {
                at: 3,
                rows: (values.payoutLater
                  ? [["Payout", "Added later"]]
                  : [
                      [
                        "Payout",
                        `${values.method === "MOBILE_MONEY" ? "Mobile Money" : "Bank"} · ${provider}`,
                      ],
                      [
                        "Account",
                        values.accountNumber ? `•••• ${values.accountNumber.slice(-4)}` : "",
                      ],
                      ["Account name", values.accountName],
                    ]) as [string, string][],
              },
            ].map((group) => (
              <section
                key={group.at}
                className="flex flex-col gap-2 border-b border-line pb-4 last:border-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-navy">{STEPS[group.at].title}</h2>
                  <Button variant="link" onClick={() => goTo(group.at)}>
                    Edit<span className="sr-only"> {STEPS[group.at].title}</span>
                  </Button>
                </div>
                <Summary rows={group.rows} />
              </section>
            ))}
            <p className="text-[13px] leading-[18px] text-ink-muted">
              By submitting you confirm these details are true. ChooLink reviews every store before
              it can sell.
            </p>
          </div>
        ) : null}
        {step === 5 ? (
          <div className="flex flex-col gap-4">
            {policy.isPending ? (
              <Skeleton className="h-72 rounded-xl" />
            ) : policy.isError ? (
              <ErrorState
                error={policy.error}
                onRetry={() => void policy.refetch()}
                retrying={policy.isFetching}
              />
            ) : (
              <>
                <div>
                  <h2 className="text-[18px] leading-6 font-bold text-navy">
                    {policy.data.title}
                  </h2>
                  <p className="mt-1 text-[14px] leading-5 text-ink-muted">
                    Version {policy.data.version} · {policy.data.summary}
                  </p>
                </div>
                <div className="max-h-80 overflow-y-auto rounded-xl border border-line bg-white p-4">
                  <SafeMarkdown source={policy.data.body} />
                </div>
                <Link
                  href={"/vendor-refund-policy" as Route}
                  target="_blank"
                  rel="noreferrer"
                  className="w-fit text-[14px] font-semibold text-navy underline"
                >
                  Open the full policy in a new page
                </Link>
                <Checkbox
                  checked={policyAccepted}
                  onCheckedChange={(checked) => {
                    setPolicyAccepted(checked);
                    setPolicyError(null);
                  }}
                  aria-invalid={Boolean(policyError)}
                >
                  I have read and accept the ChooLink Vendor Refund Policy (version{" "}
                  {policy.data.version}).
                </Checkbox>
                {policyError ? (
                  <p role="alert" className="text-[13px] font-semibold text-danger">
                    {policyError}
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </Card>

      <div className="flex gap-3">
        {step > 0 ? (
          <Button
            variant="outline"
            size="lg"
            onClick={() => goTo(step - 1)}
            disabled={isSubmitting}
          >
            Back
          </Button>
        ) : (
          <Button asChild variant="outline" size="lg">
            <Link href={"/sell" as Route}>Cancel</Link>
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          // Different keys: the clicked Continue button is replaced, never turned into the submit button mid-click
          // (which would make the browser submit the form).
          <Button key="continue" size="lg" className="flex-1" onClick={() => void next()}>
            Continue
          </Button>
        ) : (
          <NetworkButton
            key="submit"
            type="submit"
            size="lg"
            className="flex-1"
            loading={isSubmitting}
            loadingLabel="Submitting…"
            disabled={!policy.data || !policyAccepted}
          >
            Submit application
          </NetworkButton>
        )}
      </div>
    </form>
  );
}
