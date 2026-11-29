"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { ApiError } from "@/lib/api/errors";

/** The 404 state for an area: calm wording and a way back. */
export function AreaNotFound({
  homeHref = "/",
  homeLabel = "Back to ChooLink",
}: {
  homeHref?: "/" | "/vendor" | "/admin";
  homeLabel?: string;
}) {
  return (
    <EmptyState
      title="We couldn't find that page"
      description="It may have moved, or the link may be wrong."
      action={
        <Button asChild>
          <Link href={homeHref}>{homeLabel}</Link>
        </Button>
      }
      className="my-auto"
      headingLevel={1}
    />
  );
}

/** The error-boundary state for an area, with a retry and the error reference for support. */
export function AreaError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="my-auto">
      <ErrorState
        error={
          new ApiError({
            status: 500,
            code: "CLIENT_RENDER",
            key: "render_error",
            message: "Something went wrong showing this page. Please try again.",
            requestId: error.digest,
          })
        }
        onRetry={reset}
      />
    </div>
  );
}
