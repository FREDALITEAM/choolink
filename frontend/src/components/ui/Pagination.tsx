import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ApiMeta } from "@/lib/api/types/common";
import { Button } from "./Button";

type Props = {
  /** The `meta` the API returns with a list. */
  meta: Pick<ApiMeta, "page" | "totalPages" | "total">;
  onPageChange: (page: number) => void;
  disabled?: boolean;
};

export function Pagination({ meta, onPageChange, disabled }: Props) {
  const page = meta.page ?? 1;
  const totalPages = meta.totalPages ?? 1;
  if (totalPages <= 1) return null;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3">
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft size={18} strokeWidth={1.75} aria-hidden />
        Previous
      </Button>
      <p
        className="text-[13px] leading-[18px] font-medium text-ink-muted tabular-nums"
        aria-live="polite"
      >
        Page {page} of {totalPages}
        {meta.total !== undefined ? ` · ${meta.total} in total` : ""}
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        Next
        <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
      </Button>
    </nav>
  );
}
