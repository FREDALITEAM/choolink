"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { formatWait, useCooldown } from "@/lib/hooks/useCooldown";
import { toast } from "@/lib/toast";
import { useResendCode } from "./hooks";
import { readCooldown } from "./resend";

type Props = {
  /** Canonical +233 number. */
  phone: string;
  purpose: "PHONE_VERIFY" | "PASSWORD_RESET";
  /** Shown when the request fails for a reason other than the cooldown. */
  onError: (message: string) => void;
};

/** "Send a new code" with the backend's cooldown as a visible timer. */
export function CodeResend({ phone, purpose, onError }: Props) {
  const resend = useResendCode(purpose);
  const { remaining, start } = useCooldown();

  useEffect(() => {
    const timer = setTimeout(() => {
      const left = readCooldown(phone);
      if (left > 0) start(left);
    }, 0);
    return () => clearTimeout(timer);
  }, [phone, start]);

  async function send() {
    try {
      const result = await resend.mutateAsync(phone);
      start(result.resendAfterSeconds);
      toast.success("If this number can receive a code, a new one is on its way.");
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.key === "code_resend_too_soon" || error.key === "code_limit_reached") &&
        error.retryAfterSeconds
      ) {
        start(error.retryAfterSeconds);
      }
      onError(errorMessage(error));
    }
  }

  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <Button
        variant="outline"
        onClick={send}
        disabled={remaining > 0}
        loading={resend.isPending}
        loadingLabel="Sending…"
      >
        Send a new code
      </Button>
      <p
        aria-live="polite"
        className="min-h-[18px] text-[13px] leading-[18px] font-medium text-ink-muted tabular-nums"
      >
        {remaining > 0
          ? `You can ask again in ${formatWait(remaining)}.`
          : ""}
      </p>
    </div>
  );
}
