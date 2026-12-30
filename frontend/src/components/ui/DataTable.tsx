"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "./Skeleton";

export type Column<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "left" | "right";
  /** On the card layout under 768px, the first column becomes the card title and the rest show as label: value. */
  hideOnMobile?: boolean;
};

type Props<Row> = {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  onRowClick?: (row: Row) => void;
  loading?: boolean;
  /** Shown when there are no rows and nothing is loading. Usually an EmptyState. */
  empty?: ReactNode;
  caption: string;
  className?: string;
};

const SKELETON_ROWS = 5;

/** A table from 768px up, a list of cards below. Sticky header; whole rows are clickable and keyboard-operable. */
export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  onRowClick,
  loading,
  empty,
  caption,
  className,
}: Props<Row>) {
  if (!loading && rows.length === 0 && empty) return <div className={className}>{empty}</div>;

  const activate = (row: Row) => (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowClick?.(row);
    }
  };
  const clickRow = (row: Row) => (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('a, button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')
    ) {
      return;
    }
    onRowClick?.(row);
  };
  const [title, ...rest] = columns;
  const mobileColumns = rest.filter((column) => !column.hideOnMobile);

  return (
    <div className={className}>
      <div className="hidden max-h-[70dvh] overflow-auto overscroll-contain rounded-xl border border-line bg-surface md:block">
        <table className="w-full border-collapse text-left text-[15px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-navy-50">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    "px-4 py-3 text-[13px] leading-[18px] font-semibold text-ink-muted",
                    column.align === "right" && "text-right",
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody aria-busy={loading || undefined}>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <tr key={i} className="border-t border-line">
                    {columns.map((column) => (
                      <td key={column.key} className="px-4 py-3">
                        <Skeleton className="h-5 w-full max-w-40" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={getRowId(row)}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? clickRow(row) : undefined}
                    onKeyDown={onRowClick ? activate(row) : undefined}
                    className={cn(
                      "border-t border-line",
                      onRowClick &&
                        "cursor-pointer hover:bg-navy-50 focus-visible:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none focus-visible:ring-inset",
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          "px-4 py-3 align-middle",
                          column.align === "right" && "text-right",
                        )}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      <ul
        aria-label={caption}
        aria-busy={loading || undefined}
        className="flex flex-col gap-3 md:hidden"
      >
        {loading
          ? Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="rounded-xl border border-line bg-surface p-4">
                <Skeleton className="mb-3 h-5 w-2/3" />
                <Skeleton className="h-4 w-full" />
              </li>
            ))
          : rows.map((row) => (
              <li
                key={getRowId(row)}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? clickRow(row) : undefined}
                onKeyDown={onRowClick ? activate(row) : undefined}
                className={cn(
                  "rounded-xl border border-line bg-surface p-4 shadow-card",
                  onRowClick &&
                    "cursor-pointer focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                )}
              >
                <div className="mb-2 font-semibold text-navy">{title.cell(row)}</div>
                <dl className="flex flex-col gap-1">
                  {mobileColumns.map((column) => (
                    <div key={column.key} className="flex items-baseline justify-between gap-4">
                      <dt className="text-[13px] leading-[18px] font-medium text-ink-muted">
                        {column.header}
                      </dt>
                      <dd className="text-right text-[15px]">{column.cell(row)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
      </ul>
    </div>
  );
}
