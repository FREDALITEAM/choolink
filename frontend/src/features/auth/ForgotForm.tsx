"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AuthCard } from "@/components/shared/AuthCard";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import { toast } from "@/lib/toast";
import { toE164, useForgotPassword } from "./hooks";
import { phoneSchema, type PhoneInput as PhoneValues } from "./schemas";

export function ForgotForm() {
  const router = useRouter();
  const forgot = useForgotPassword();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PhoneValues>({ resolver: zodResolver(phoneSchema) });

  const onSubmit = handleSubmit(async ({ phone }) => {
    setFormError(null);
    const e164 = toE164(phone);
    try {
      await forgot.mutateAsync(e164);
      // The answer is the same whether or not the number has an account, so we never say which.
      toast.info("If this number has an account, a reset code is on its way.");
      router.push(`/reset?phone=${encodeURIComponent(e164)}` as Route);
    } catch (error) {
      if (!applyApiErrors(error, setError, ["phone"])) setFormError(errorMessage(error));
    }
  });

  return (
    <AuthCard
      title="Reset your password"
      description="Enter the phone number you signed up with and we will text you a code."
      footer={
        <>
          Remembered it? <TextLink href="/login">Sign in</TextLink>
        </>
      }
    >
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Phone number" error={errors.phone?.message}>
          {(control) => <PhoneInput {...control} {...register("phone")} />}
        </FormField>
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={forgot.isPending}
          loadingLabel="Sending the code…"
        >
          Send reset code
        </Button>
      </form>
    </AuthCard>
  );
}
