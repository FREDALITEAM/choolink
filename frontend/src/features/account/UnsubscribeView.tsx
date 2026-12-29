"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormAlert } from "@/components/ui/FormAlert";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";

const INVALID_LINK = "This link is not valid. Sign in and turn it off in your account settings.";

export function UnsubscribeView({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  async function unsubscribe() {
    if (!token || pending) {
      if (!token) setError(INVALID_LINK);
      return;
    }
    setPending(true);
    setError(null);
    setRetryAfter(null);
    try {
      await api.post("unsubscribe", { body: { token }, noRedirect: true });
      setDone(true);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 400) {
        setError(INVALID_LINK);
      } else {
        setError(errorMessage(cause));
        if (cause instanceof ApiError && cause.status === 429) {
          setRetryAfter(cause.retryAfterSeconds ?? null);
        }
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-navy-50 px-4 py-8">
      <Card className="w-full max-w-lg p-5 md:p-7">
        <h1 className="text-[24px] leading-[30px] font-bold text-navy">Offers and news</h1>
        {done ? (
          <div className="mt-4 flex flex-col gap-4">
            <p role="status" className="text-[15px] leading-[22px] text-ink">
              You will no longer get offers and news. Order and account messages still arrive.
            </p>
            <Link
              href="/login?next=%2Faccount"
              className="min-h-11 w-fit rounded-lg font-semibold text-navy underline decoration-gold underline-offset-4 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
            >
              Sign in to change your preferences
            </Link>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            <p className="text-[15px] leading-[22px] text-ink">
              Stop promotional offers and news sent by ChooLink. Account and order messages will
              still arrive.
            </p>
            {error ? (
              <div className="flex flex-col gap-1">
                <FormAlert>{error}</FormAlert>
                {retryAfter !== null ? (
                  <p className="text-[13px] text-ink-muted">Try again in {retryAfter} seconds.</p>
                ) : null}
              </div>
            ) : null}
            <Button onClick={() => void unsubscribe()} loading={pending}>
              Stop offers and news
            </Button>
          </div>
        )}
      </Card>
    </main>
  );
}
