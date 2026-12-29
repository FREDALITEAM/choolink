import { ApiError } from "@/lib/api/errors";

export function RateLimitNotice({ error }: { error: unknown }) {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  return (
    <p role="status" className="text-[13px] leading-5 text-ink-muted">
      Try again in {error.retryAfterSeconds ?? "a short while"} seconds.
    </p>
  );
}
