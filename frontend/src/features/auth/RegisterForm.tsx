"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AuthStoryPanel } from "@/components/shared/AuthStoryPanel";
import { PasswordChecklist } from "@/components/shared/PasswordChecklist";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Logo } from "@/components/ui/Logo";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import { safeNext } from "@/lib/auth/next-path";
import { useRegister } from "./hooks";
import { registerSchema, type RegisterInput } from "./schemas";

const FIELDS = ["firstName", "lastName", "phone", "password"] as const;

export function RegisterForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const registerAccount = useRegister();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { password: "" },
  });
  const password = useWatch({ control, name: "password" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { phone } = await registerAccount.mutateAsync(values);
      const query = new URLSearchParams({ phone });
      if (next) query.set("next", safeNext(next));
      router.push(`/verify?${query.toString()}` as Route);
    } catch (error) {
      if (error instanceof ApiError && error.key === "phone_taken") {
        setError("phone", { type: "server", message: error.message });
      } else if (!applyApiErrors(error, setError, FIELDS)) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <main className="grid min-h-dvh bg-surface md:grid-cols-[1.02fr_.98fr]">
      <div className="hidden md:flex">
        <AuthStoryPanel
          eyebrow="Good things start here"
          title={
            <>
              Your next meal
              <br />
              is closer than
              <br />
              <span className="text-gold">you think.</span>
            </>
          }
          description="Create your free ChooLink account to discover local food, order from nearby kitchens, or help someone else enjoy a meal."
          firstHighlight="Find your new favourite"
          secondHighlight="Make someone's day"
          footer="One account. More ways to share good food."
        />
      </div>
      <section className="flex flex-col items-center justify-start bg-canvas px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8 sm:px-8 md:justify-center md:px-8 md:py-10 lg:px-14">
        <div className="mb-4 flex w-full max-w-[480px] items-center justify-between md:hidden">
          <Link
            href="/"
            aria-label="ChooLink home"
            className="rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <Logo />
          </Link>
          <TextLink href="/login" className="text-[14px] no-underline">
            Sign in
          </TextLink>
        </div>
        <div className="w-full max-w-[480px] rounded-2xl border border-line bg-surface p-5 shadow-raised sm:p-8">
          <div className="mb-5 flex flex-col gap-1.5 text-center sm:mb-7">
            <h1 className="text-[26px] leading-8 font-extrabold tracking-[-0.03em] text-navy sm:text-[32px] sm:leading-9">
              Create account
            </h1>
            <p className="text-[14px] leading-5 text-ink-muted sm:text-[15px] sm:leading-[22px]">
              Order Ghanaian meals in under a minute.
            </p>
          </div>
          <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            {formError ? <FormAlert>{formError}</FormAlert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="First name" error={errors.firstName?.message}>
                {(control) => (
                  <Input {...control} autoComplete="given-name" {...register("firstName")} />
                )}
              </FormField>
              <FormField label="Last name" error={errors.lastName?.message}>
                {(control) => (
                  <Input {...control} autoComplete="family-name" {...register("lastName")} />
                )}
              </FormField>
            </div>
            <FormField label="Phone number" error={errors.phone?.message}>
              {(control) => <PhoneInput {...control} {...register("phone")} />}
            </FormField>
            <FormField label="Password" error={errors.password?.message}>
              {(control) => (
                <PasswordInput {...control} autoComplete="new-password" {...register("password")} />
              )}
            </FormField>
            <PasswordChecklist password={password} level="standard" />
            <Button
              type="submit"
              size="lg"
              fullWidth
              loading={registerAccount.isPending}
              loadingLabel="Creating your account…"
              aria-label="Create account"
            >
              Create account
            </Button>
          </form>
          <p className="mt-6 text-center text-[14px] leading-5 text-ink-muted">
            Already have an account?{" "}
            <TextLink href="/login" className="no-underline">
              Sign in
            </TextLink>
          </p>
          <p className="mt-4 text-center text-[14px] leading-5 text-ink-muted">
            Have a food business?{" "}
            <TextLink href="/sell" className="no-underline">
              Explore selling on ChooLink
            </TextLink>
          </p>
        </div>
        <Link
          href="/"
          className="mt-3 inline-flex min-h-10 w-full max-w-[480px] items-center justify-center gap-1.5 text-[14px] font-semibold text-navy hover:underline focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <ArrowLeft size={17} strokeWidth={1.8} aria-hidden /> Back to home
        </Link>
      </section>
    </main>
  );
}
