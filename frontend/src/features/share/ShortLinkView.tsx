"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { ShareResolutionDto } from "@/lib/api/types/engagement";
import { mealHref, vendorHref } from "@/lib/routes";

export function ShortLinkView({ code }: { code: string }) {
  const router = useRouter();
  const requestedCode = useRef<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (requestedCode.current === code) return;
    requestedCode.current = code;
    const controller = new AbortController();
    setError(null);
    setNotFound(false);
    setLoading(true);

    void api
      .get<ShareResolutionDto>(`s/${encodeURIComponent(code)}`, {
        query: { count: 1 },
        signal: controller.signal,
        noRedirect: true,
      })
      .then(({ data }) => {
        const href =
          data.kind === "MEAL" && data.target.mealId
            ? (`${mealHref(data.target.mealId)}?fromShare=1` as Route)
            : data.kind === "VENDOR" && data.target.vendorSlug
              ? vendorHref(data.target.vendorSlug)
              : null;
        if (!href) {
          setNotFound(true);
          return;
        }
        router.replace(href);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 404) setNotFound(true);
        else setError(cause);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [attempt, code, router]);

  function retry() {
    requestedCode.current = null;
    setAttempt((current) => current + 1);
  }

  if (notFound) {
    return (
      <Card className="mx-auto flex w-full max-w-lg flex-col items-center gap-3 p-6 text-center sm:p-8">
        <h1 className="text-[22px] leading-7 font-bold text-navy">This link is no longer valid</h1>
        <p className="text-[15px] leading-[22px] text-ink-muted">
          It may have expired or the item is no longer available.
        </p>
        <Button asChild>
          <Link href={"/" as Route}>Go to ChooLink</Link>
        </Button>
      </Card>
    );
  }
  if (error) return <ErrorState error={error} onRetry={retry} />;

  return (
    <div role="status" className="mx-auto flex w-full max-w-lg items-center justify-center gap-3 py-16">
      <Spinner className="size-5" />
      <p className="text-[15px] font-semibold text-navy">
        {loading ? "Opening your shared link…" : "Taking you there…"}
      </p>
    </div>
  );
}
