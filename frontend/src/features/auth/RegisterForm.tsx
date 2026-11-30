"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AuthStoryPanel } from "@/components/shared/AuthStoryPanel";
import { PasswordChecklist } from "@/components/shared/PasswordChecklist";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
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
    <main className="grid min-h-dvh bg-white md:grid-cols-[1.02fr_.98fr]">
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
      <section className="flex items-center justify-center bg-canvas px-5 py-10 sm:px-10 md:px-8 lg:px-14">
        <div className="w-full max-w-[480px] rounded-2xl border border-line bg-white p-6 shadow-raised sm:p-8">
          <div className="mb-7 flex flex-col gap-2">
            <p className="text-[12px] leading-4 font-bold tracking-[0.14em] text-gold-600 uppercase">
              Join ChooLink
            </p>
            <h2 className="text-[30px] leading-9 font-extrabold tracking-[-0.035em] text-navy sm:text-[34px]">
              Pull up a chair
            </h2>
            <p className="text-[15px] leading-[22px] text-ink-muted">
              Create your ChooLink account in a minute.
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
              Let&apos;s chop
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
      </section>
    </main>
  );
}
