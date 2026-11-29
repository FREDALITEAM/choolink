"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AuthCard } from "@/components/shared/AuthCard";
import { PasswordChecklist } from "@/components/shared/PasswordChecklist";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { OtpInput } from "@/components/ui/OtpInput";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import { formatPhone, parseGhanaPhone } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { CodeResend } from "./CodeResend";
import { useResetPassword } from "./hooks";
import { resetSchema, type ResetInput } from "./schemas";

export function ResetForm() {
  const router = useRouter();
  const parsed = parseGhanaPhone(useSearchParams().get("phone") ?? "");
  const reset = useResetPassword();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetInput>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: "", newPassword: "" },
  });
  const newPassword = useWatch({ control, name: "newPassword" });

  if (!parsed.ok) {
    return (
      <AuthCard
        title="Reset your password"
        description="We need to know which number to send the code to."
      >
        <FormAlert tone="info">
          Start at <TextLink href="/forgot">Forgot your password</TextLink> and we will send a code.
        </FormAlert>
      </AuthCard>
    );
  }
  const phone = parsed.e164;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await reset.mutateAsync({ phone, code: values.code, newPassword: values.newPassword });
      toast.success("Password changed. You can sign in now.");
      router.replace("/login");
    } catch (error) {
      const placed = applyApiErrors(error, setError, ["code", "newPassword"]);
      if (!placed) setFormError(errorMessage(error));
    }
  });

  return (
    <AuthCard
      title="Choose a new password"
      description={
        <>
          Enter the code we sent to{" "}
          <strong className="text-navy tabular-nums">{formatPhone(phone)}</strong> and pick a new
          password.
        </>
      }
      footer={
        <>
          <TextLink href="/login">Back to sign in</TextLink>
        </>
      }
    >
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="6-digit code" error={errors.code?.message}>
          {(field) => (
            <Controller
              control={control}
              name="code"
              render={({ field: { value, onChange } }) => (
                <OtpInput
                  id={field.id}
                  aria-describedby={field["aria-describedby"]}
                  value={value}
                  onChange={onChange}
                  invalid={Boolean(errors.code)}
                />
              )}
            />
          )}
        </FormField>
        <FormField label="New password" error={errors.newPassword?.message}>
          {(field) => (
            <PasswordInput {...field} autoComplete="new-password" {...register("newPassword")} />
          )}
        </FormField>
        <PasswordChecklist password={newPassword} level="standard" />
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={reset.isPending}
          loadingLabel="Changing your password…"
        >
          Change password
        </Button>
      </form>
      <CodeResend phone={phone} purpose="PASSWORD_RESET" onError={setFormError} />
    </AuthCard>
  );
}
