"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AuthCard } from "@/components/shared/AuthCard";
import { PasswordChecklist } from "@/components/shared/PasswordChecklist";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import { toast } from "@/lib/toast";
import { useActivate } from "./hooks";
import { activateSchema, type ActivateInput } from "./schemas";

function ExpiredLink() {
  return (
    <AuthCard
      title="This link has expired"
      description="Activation links work once and only for a limited time."
      footer={<TextLink href="/login">Go to sign in</TextLink>}
    >
      <FormAlert>
        This link is invalid or has expired. Ask an administrator to send you a new one.
      </FormAlert>
    </AuthCard>
  );
}

export function ActivateForm() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const activate = useActivate();
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<ActivateInput>({
    resolver: zodResolver(activateSchema),
    defaultValues: { password: "", confirm: "" },
  });
  const password = useWatch({ control, name: "password" });

  if (!token || expired) return <ExpiredLink />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await activate.mutateAsync({ token, password: values.password });
      toast.success("Your account is active. Welcome to the ChooLink team.");
      router.replace("/admin");
    } catch (error) {
      if (error instanceof ApiError && error.key === "invalid_token") {
        setExpired(true);
      } else if (!applyApiErrors(error, setError, ["password"])) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <AuthCard
      title="Activate your account"
      description="Choose a password to finish setting up your ChooLink administrator account."
    >
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Password" error={errors.password?.message}>
          {(field) => (
            <PasswordInput {...field} autoComplete="new-password" {...register("password")} />
          )}
        </FormField>
        <PasswordChecklist password={password} level="strong" />
        <FormField label="Type it again" error={errors.confirm?.message}>
          {(field) => (
            <PasswordInput {...field} autoComplete="new-password" {...register("confirm")} />
          )}
        </FormField>
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={activate.isPending}
          loadingLabel="Activating…"
        >
          Activate account
        </Button>
      </form>
    </AuthCard>
  );
}
