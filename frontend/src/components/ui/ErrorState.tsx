import { AlertCircle } from "lucide-react";
import { errorMessage, ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

type Props = {
  /** An ApiError (message and request id are read from it) or a plain message. */
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  title?: string;
  className?: string;
};

/** The friendly message, a "Try again" button and the request id in small text for support. */
export function ErrorState({
  error,
  onRetry,
  retrying,
  title = "Something went wrong",
  className,
}: Props) {
  const requestId = error instanceof ApiError ? error.requestId : undefined;
  const message = typeof error === "string" ? error : errorMessage(error);

  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center gap-3 px-6 py-10 text-center", className)}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-danger-50 text-danger">
        <AlertCircle size={28} strokeWidth={1.75} aria-hidden />
      </span>
      <h2 className="text-[18px] leading-6 font-bold text-navy">{title}</h2>
      <p className="max-w-xs text-[15px] leading-[22px] text-ink-muted">{message}</p>
      {onRetry ? (
        <Button variant="outline" onClick={onRetry} loading={retrying} loadingLabel="Trying again…">
          Try again
        </Button>
      ) : null}
      {requestId ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">Reference: {requestId}</p>
      ) : null}
    </div>
  );
}
