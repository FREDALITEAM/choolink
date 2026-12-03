"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AuthCard } from "@/components/shared/AuthCard";
import { Button } from "@/components/ui/Button";
import { Cloche } from "@/components/ui/Cloche";
import { FormAlert } from "@/components/ui/FormAlert";
import { errorMessage } from "@/lib/api/errors";
import { useMe, useResendEmailLink, useVerifyEmail } from "./hooks";

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

/**
 * The page the "confirm your e-mail" link opens. Works signed out. The token is sent once (a mutation, not a read) and then
 * removed from the address bar, so it does not linger in history or get shared by accident.
 */
export function VerifyEmailView() {
  const params = useSearchParams();
  // Read once: clearing the address bar below must not change what this visit is about.
  const [token] = useState(() => params.get("token") ?? "");
  const valid = TOKEN.test(token);
  const verify = useVerifyEmail();
  const sent = useRef(false);

  useEffect(() => {
    if (!valid || sent.current) return;
    sent.current = true;
    verify.mutate(token);
    window.history.replaceState(null, "", "/verify-email");
  }, [token, valid, verify]);

  if (valid && !verify.isSuccess && !verify.error) {
    return <Cloche label="Confirming your e-mail…" size="lg" className="my-12" />;
  }

  if (verify.isSuccess) {
    return (
      <AuthCard title="E-mail confirmed" description={verify.data?.email}>
        <FormAlert tone="success">E-mail confirmed. You can now sign in with it.</FormAlert>
        <Button asChild className="w-fit">
          <Link href="/">Go to ChooLink</Link>
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="We couldn't confirm your e-mail">
      <FormAlert>
        {verify.error
          ? errorMessage(verify.error)
          : "This link is incomplete. Open it again from the e-mail, or ask for a new one."}
      </FormAlert>
      <NewLink />
    </AuthCard>
  );
}

/** "Send a new link" for a signed-in person; a visitor is asked to sign in first (with their phone number). */
function NewLink() {
  const me = useMe();
  const resend = useResendEmailLink();
  if (me.isPending) return null;
  if (!me.data) {
    return (
      <p className="text-[15px] text-ink-muted">
        <Link href="/login?next=%2Faccount" className="font-semibold text-navy underline">
          Sign in with your phone number
        </Link>{" "}
        to get a new link from your account page.
      </p>
    );
  }
  return (
    <Button
      className="w-fit"
      onClick={() => resend.mutate()}
      loading={resend.isPending}
      loadingLabel="Sending…"
      disabled={resend.isSuccess}
    >
      {resend.isSuccess ? "Link sent" : "Send a new link"}
    </Button>
  );
}
