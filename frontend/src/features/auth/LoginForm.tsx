"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AuthStoryPanel } from "@/components/shared/AuthStoryPanel";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Logo } from "@/components/ui/Logo";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import { nextRoute } from "@/lib/auth/navigate";
import { safeNext } from "@/lib/auth/next-path";
import { parseGhanaPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { useLogin, useResendCode } from "./hooks";
import { loginSchema, type LoginInput } from "./schemas";

const FIELDS = ["identifier", "password"] as const;

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const login = useLogin();
  const resend = useResendCode("PHONE_VERIFY");
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { data } = await login.mutateAsync(values);
      // without a `next`, buyers land on Explore, vendors in their workspace, admins in the console
      const home = data.user.isAdmin
        ? "/admin"
        : data.user.vendors.length > 0
          ? "/vendor"
          : "/explore";
      window.location.replace(nextRoute(next, home));
    } catch (error) {
      if (error instanceof ApiError && error.key === "phone_not_verified") {
        await goToVerification(values.identifier);
        return;
      }
      if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  });

  /** The password was right but the phone was never confirmed: send a fresh code and continue on the verify screen. */
  async function goToVerification(identifier: string) {
    const phone = parseGhanaPhone(identifier);
    if (!phone.ok) {
      setFormError(
        "Confirm your phone number first. Sign in with your phone number and we will send you a new code.",
      );
      return;
    }
    let codeWasRecentlySent = false;
    try {
      await resend.mutateAsync(phone.e164);
    } catch (error) {
      if (error instanceof ApiError && error.key === "code_resend_too_soon") {
        codeWasRecentlySent = true;
      } else {
        setFormError(
          `Your password is correct, but we couldn't send a verification code. ${errorMessage(error)}`,
        );
        return;
      }
    }
    const query = new URLSearchParams({ phone: phone.e164 });
    if (next) query.set("next", safeNext(next));
    router.replace(`/verify?${query.toString()}` as Route);
    toast.info(
      codeWasRecentlySent
        ? "A verification code was sent recently. Use the latest code to continue."
        : "Confirm your phone number to continue.",
    );
  }

  return (
    <main className="grid min-h-dvh bg-surface md:grid-cols-[1.02fr_.98fr]">
      <div className="hidden md:flex">
        <AuthStoryPanel
          eyebrow="A little closer to home"
          title={
            <>
              Good food.
              <br />
              Good people.
              <br />
              <span className="text-gold">Right around you.</span>
            </>
          }
          description="ChooLink brings you closer to delicious meals made by local vendors. Find your next favourite, place an order, and keep your community cooking."
          firstHighlight="Discover local meals"
          secondHighlight="Support your community"
          footer="A better way to find the good stuff around the corner."
        />
      </div>

      <section className="flex flex-col items-center justify-start bg-canvas px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8 sm:px-8 md:justify-center md:px-8 md:py-10 lg:px-14">
        <div className="mb-4 flex w-full max-w-[440px] items-center justify-between md:hidden">
          <Link
            href="/"
            aria-label="ChooLink home"
            className="rounded-lg focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
          >
            <Logo />
          </Link>
          <TextLink
            href={
              next
                ? (`/register?next=${encodeURIComponent(safeNext(next))}` as Route)
                : "/register"
            }
            className="text-[14px] no-underline"
          >
            Create account
          </TextLink>
        </div>
        <div className="w-full max-w-[440px] rounded-2xl border border-line bg-surface p-5 shadow-raised sm:p-8">
          <div className="mb-6 flex flex-col gap-1.5 text-center sm:mb-8">
            <h1 className="text-[26px] leading-8 font-extrabold tracking-[-0.03em] text-navy sm:text-[32px] sm:leading-9">
              Sign in to ChooLink
            </h1>
            <p className="text-[14px] leading-5 text-ink-muted sm:text-[15px] sm:leading-[22px]">
              Your next great meal is just around the corner.
            </p>
          </div>

          <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
            {formError ? <FormAlert>{formError}</FormAlert> : null}
            <FormField
              label="Phone number or email"
              help="Signing in with e-mail works after you confirm it. You can always use your phone number."
              error={errors.identifier?.message}
            >
              {(control) => (
                <Input
                  {...control}
                  autoComplete="username"
                  autoCapitalize="none"
                  inputMode="email"
                  placeholder="024 123 4567"
                  {...register("identifier")}
                />
              )}
            </FormField>
            <FormField label="Password" error={errors.password?.message}>
              {(control) => (
                <PasswordInput
                  {...control}
                  autoComplete="current-password"
                  {...register("password")}
                />
              )}
            </FormField>
            <div className="-mt-2 flex justify-end">
              <TextLink href="/forgot" className="text-[14px] no-underline">
                Forgot your password?
              </TextLink>
            </div>
            <Button
              type="submit"
              size="lg"
              fullWidth
              className="min-h-13 rounded-xl shadow-card"
              loading={isSubmitting || login.isPending || resend.isPending}
              loadingLabel={
                resend.isPending ? "Sending verification code…" : "Checking your details…"
              }
            >
              Sign in
              <ArrowRight size={18} strokeWidth={2} aria-hidden />
            </Button>
          </form>

          <p className="mt-7 text-center text-[14px] leading-5 text-ink-muted">
            New to ChooLink?{" "}
            <TextLink
              href={
                next
                  ? (`/register?next=${encodeURIComponent(safeNext(next))}` as Route)
                  : "/register"
              }
              className="text-[14px] no-underline"
            >
              Create an account
            </TextLink>
          </p>
          <p className="mt-12 text-center text-[12px] leading-4 text-ink-muted/80">
            By signing in, you’re picking up where good food begins.
          </p>
        </div>
        <Link
          href="/"
          className="mt-3 inline-flex min-h-10 w-full max-w-[440px] items-center justify-center gap-1.5 text-[14px] font-semibold text-navy hover:underline focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <ArrowLeft size={17} strokeWidth={1.8} aria-hidden /> Back to home
        </Link>
      </section>
    </main>
  );
}
