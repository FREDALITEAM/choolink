"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { OtpInput } from "@/components/ui/OtpInput";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { useMe } from "@/features/auth/hooks";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { useCooldown } from "@/lib/hooks/useCooldown";
import { BackLink } from "./BackLink";
import { useConfirmPhoneChange, useRequestPhoneChange } from "./hooks";

/** Change the account's phone number: a code goes to the NEW number, and the change happens only once it is entered. */
export function PhoneChangeView() {
  const me = useMe();
  const request = useRequestPhoneChange();
  const confirm = useConfirmPhoneChange();
  const { remaining, start } = useCooldown();
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function send(target: string) {
    setError(null);
    const parsed = parseGhanaPhone(target);
    if (!parsed.ok) {
      setError(phoneProblemMessage(parsed.problem));
      return;
    }
    if (parsed.e164 === me.data?.phone) {
      setError("That is already your phone number.");
      return;
    }
    try {
      const result = await request.mutateAsync(parsed.e164);
      setSentTo(parsed.e164);
      setCode("");
      start(result.resendAfterSeconds);
    } catch (failure) {
      if (failure instanceof ApiError && failure.retryAfterSeconds)
        start(failure.retryAfterSeconds);
      setError(errorMessage(failure));
    }
  }

  async function submit(value: string) {
    if (confirm.isPending) return;
    setError(null);
    try {
      await confirm.mutateAsync(value);
      setSentTo(null);
      setPhone("");
      setCode("");
    } catch (failure) {
      setError(errorMessage(failure));
      setCode("");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <BackLink />
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Phone number
      </h1>
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <p className="text-[15px] text-ink">
          Current number:{" "}
          <strong className="tabular-nums">
            {me.data?.phone ? formatPhone(me.data.phone) : "not set"}
          </strong>
        </p>

        {sentTo === null ? (
          <form
            method="post"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void send(phone);
            }}
            className="flex flex-col gap-4"
          >
            <FormField
              label="New phone number"
              help="We will text a 6-digit code to the new number."
              error={error ?? undefined}
            >
              {(control) => (
                <PhoneInput {...control} value={phone} onChange={(e) => setPhone(e.target.value)} />
              )}
            </FormField>
            <Button
              type="submit"
              className="w-fit"
              loading={request.isPending}
              loadingLabel="Sending the code…"
              disabled={remaining > 0}
            >
              Send code
            </Button>
            {remaining > 0 ? (
              <p className="text-[13px] text-ink-muted">
                You can ask again in {remaining} seconds.
              </p>
            ) : null}
          </form>
        ) : (
          <form
            method="post"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (code.length === 6) void submit(code);
            }}
            className="flex flex-col gap-4"
          >
            <FormAlert tone="info">We sent a code to {formatPhone(sentTo)}.</FormAlert>
            <FormField label="6-digit code" error={error ?? undefined}>
              {(control) => (
                <OtpInput
                  id={control.id}
                  aria-describedby={control["aria-describedby"]}
                  value={code}
                  onChange={setCode}
                  onComplete={(value) => void submit(value)}
                  invalid={Boolean(error)}
                  disabled={confirm.isPending}
                />
              )}
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                disabled={code.length < 6}
                loading={confirm.isPending}
                loadingLabel="Checking…"
              >
                Confirm new number
              </Button>
              <Button
                variant="outline"
                onClick={() => void send(sentTo)}
                disabled={remaining > 0}
                loading={request.isPending}
                loadingLabel="Sending…"
              >
                {remaining > 0 ? `Send again in ${remaining}s` : "Send a new code"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setSentTo(null);
                  setError(null);
                }}
              >
                Use a different number
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
