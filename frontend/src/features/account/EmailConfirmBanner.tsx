"use client";

import { MailWarning } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useResendEmailLink } from "@/features/auth/hooks";
import type { MeDto } from "@/lib/api/types/auth";

/** Shown while the account's e-mail is not confirmed: until then it cannot be used to sign in or receive security notices. */
export function EmailConfirmBanner({ me }: { me: MeDto }) {
  const resend = useResendEmailLink();
  if (!me.email || me.emailVerified !== false) return null;
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-xl border border-gold bg-gold-100 p-4 sm:flex-row sm:items-center"
    >
      <MailWarning size={22} strokeWidth={1.75} aria-hidden className="shrink-0 text-navy" />
      <p className="flex-1 text-[15px] leading-[22px] text-ink">
        Confirm your e-mail to sign in with it. We sent a link to <strong>{me.email}</strong>.
      </p>
      <Button
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={() => resend.mutate()}
        loading={resend.isPending}
        loadingLabel="Sending…"
        disabled={resend.isSuccess}
      >
        {resend.isSuccess ? "Link sent" : "Resend link"}
      </Button>
    </div>
  );
}
