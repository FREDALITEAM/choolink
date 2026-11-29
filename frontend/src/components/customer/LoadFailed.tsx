import { AlertCircle } from "lucide-react";
import { RefreshButton } from "@/components/shared/RefreshButton";

/** Shown by a server-rendered page when the API could not be reached. */
export function LoadFailed({ what }: { what: string }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-danger-50 text-danger">
        <AlertCircle size={28} strokeWidth={1.75} aria-hidden />
      </span>
      <h2 className="text-[18px] leading-6 font-bold text-navy">We couldn&apos;t load {what}</h2>
      <p className="max-w-xs text-[15px] leading-[22px] text-ink-muted">
        Check your connection and try again.
      </p>
      <RefreshButton />
    </div>
  );
}
