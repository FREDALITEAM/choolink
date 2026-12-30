"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard } from "@/components/shared/AuthCard";
import { TextLink } from "@/components/shared/TextLink";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { OtpInput } from "@/components/ui/OtpInput";
import { errorMessage } from "@/lib/api/errors";
import { nextRoute } from "@/lib/auth/navigate";
import { formatPhone, parseGhanaPhone } from "@/lib/format/phone";
import { CodeResend } from "./CodeResend";
import { useVerifyPhone } from "./hooks";

export function VerifyForm() {
  const router = useRouter();
  const params = useSearchParams();
  const parsed = parseGhanaPhone(params.get("phone") ?? "");
  const verify = useVerifyPhone();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!parsed.ok) {
    return (
      <AuthCard
        title="Confirm your phone number"
        description="We need to know which number to confirm."
        footer={
          <>
            <TextLink href="/register">Create an account</TextLink> or{" "}
            <TextLink href="/login">sign in</TextLink>
          </>
        }
      >
        <FormAlert tone="info">
          Start from sign in or sign-up, and we will send your code.
        </FormAlert>
      </AuthCard>
    );
  }
  const phone = parsed.e164;

  async function submit(value: string) {
    if (verify.isPending) return;
    setError(null);
    try {
      const { data } = await verify.mutateAsync({ phone, code: value });
      const home = data.user.isAdmin
        ? "/admin"
        : data.user.vendors.length > 0
          ? "/vendor"
          : "/explore";
      router.replace(nextRoute(params.get("next"), home));
    } catch (failure) {
      setError(errorMessage(failure));
      setCode("");
    }
  }

  return (
    <AuthCard
      title="Enter your code"
      description={
        <>
          We sent a 6-digit code to{" "}
          <strong className="text-navy tabular-nums">{formatPhone(phone)}</strong>. It can take a
          minute to arrive.
        </>
      }
      footer={
        <>
          Wrong number? <TextLink href="/register">Start again</TextLink>
        </>
      }
    >
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.length === 6) void submit(code);
        }}
        className="flex flex-col gap-4"
      >
        <FormField label="6-digit code" error={error ?? undefined}>
          {(control) => (
            <OtpInput
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              value={code}
              onChange={(value) => {
                setCode(value);
                if (error) setError(null);
              }}
              onComplete={(value) => void submit(value)}
              disabled={verify.isPending}
              invalid={Boolean(error)}
            />
          )}
        </FormField>
        <Button
          type="submit"
          size="lg"
          fullWidth
          disabled={code.length < 6}
          loading={verify.isPending}
          loadingLabel="Checking your code…"
        >
          Confirm
        </Button>
      </form>
      <CodeResend phone={phone} purpose="PHONE_VERIFY" onError={setError} />
    </AuthCard>
  );
}
