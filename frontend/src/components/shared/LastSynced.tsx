"use client";

import { CloudOff } from "lucide-react";
import { formatTime } from "@/lib/format/dates";
import { useOnline } from "@/lib/hooks/useOnline";

/** Offline only: when this data was last fetched ("Last updated 14:32"), from the query's `dataUpdatedAt`. */
export function LastSynced({ at }: { at: number }) {
  const online = useOnline();
  if (online || !at) return null;
  return (
    <p
      role="status"
      className="flex items-center gap-1.5 text-[13px] leading-[18px] font-semibold text-warning"
    >
      <CloudOff size={16} strokeWidth={1.75} aria-hidden />
      Last updated {formatTime(new Date(at))}. This may have changed since.
    </p>
  );
}
