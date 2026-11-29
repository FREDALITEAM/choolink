"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/lib/api/errors";
import type { ApiMeta } from "@/lib/api/types/common";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { cn } from "@/lib/utils";

/** A check made in the browser before calling the API; ActionDialog shows its message as written. */
export class FormProblem extends Error {}

export function AdminPage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
            {title}
          </h1>
          {description ? (
            <p className="max-w-2xl text-[15px] leading-[22px] text-ink-muted">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** Filters kept in the URL, so a work-queue link opens the list already filtered and the back button works. */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ""])) as Record<K, string>;
  const page = Math.max(1, Number(params.get("page")) || 1);

  function set(change: Partial<Record<K | "page", string | number>>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(change)) {
      if (value === "" || value === undefined || value === null) next.delete(key);
      else next.set(key, String(value));
    }
    if (!("page" in change)) next.delete("page");
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}` as Route, { scroll: false });
  }
  return { values, page, set };
}

const ALL = "__all";

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel = "All",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  allLabel?: string;
}) {
  const id = `filter-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div className="flex min-w-40 flex-col gap-1">
      <label htmlFor={id} className="text-[13px] leading-[18px] font-semibold text-ink-muted">
        {label}
      </label>
      <Select
        id={id}
        value={value || ALL}
        onValueChange={(v) => onChange(v === ALL ? "" : v)}
        options={[{ value: ALL, label: allLabel }, ...options]}
      />
    </div>
  );
}

/** Search box that waits for a pause in typing before it filters. */
export function SearchFilter({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(value);
  const debounced = useDebouncedValue(text, 350);
  const sent = useRef(value);
  // After the pause, tell the parent (it updates the URL); never during render.
  useEffect(() => {
    if (debounced === sent.current) return;
    sent.current = debounced;
    onChange(debounced.trim());
  }, [debounced, onChange]);
  return (
    <div className="flex min-w-56 flex-1 flex-col gap-1">
      <label
        htmlFor="admin-search"
        className="text-[13px] leading-[18px] font-semibold text-ink-muted"
      >
        {label}
      </label>
      <div className="relative">
        <Search
          size={18}
          strokeWidth={1.75}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
        />
        <Input
          id="admin-search"
          type="search"
          className="pl-10"
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
    </div>
  );
}

export function Filters({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-3">{children}</div>;
}

type ListQuery<T> = {
  data?: { data: T[]; meta?: ApiMeta };
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => unknown;
};

/** Table (cards under md) with loading, error, empty and pagination handled the same way on every list. */
export function AdminTable<T>({
  query,
  columns,
  getRowId,
  onRowClick,
  caption,
  emptyTitle,
  emptyDescription,
  onPage,
}: {
  query: ListQuery<T>;
  columns: readonly Column<T>[];
  getRowId: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption: string;
  emptyTitle: string;
  emptyDescription?: string;
  onPage?: (page: number) => void;
}) {
  if (query.isError && !query.data) {
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const meta = query.data?.meta;
  return (
    <div className="flex flex-col gap-4">
      <DataTable
        caption={caption}
        columns={columns}
        rows={query.data?.data ?? []}
        getRowId={getRowId}
        onRowClick={onRowClick}
        loading={query.isPending}
        empty={<EmptyState title={emptyTitle} description={emptyDescription} />}
        className={cn(query.isFetching && !query.isPending && "opacity-70 transition-opacity")}
      />
      {onPage && meta?.totalPages && meta.totalPages > 1 ? (
        <Pagination
          meta={{ page: meta.page ?? 1, totalPages: meta.totalPages, total: meta.total }}
          onPageChange={onPage}
          disabled={query.isFetching}
        />
      ) : null}
    </div>
  );
}

export function DetailList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</dt>
          <dd className="text-[15px] leading-[22px] break-words text-ink">
            {value === null || value === undefined || value === "" ? "—" : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Confirmation for an admin action, with an optional note (required when the API requires one) and an optional typed
 * confirmation for destructive actions. `onConfirm` throws on failure; the message shows inside the dialog.
 */
export function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel = "Saving…",
  destructive,
  note,
  typedConfirmation,
  children,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  /** Ask for a note. `min` 0 makes it optional. */
  note?: { label: string; min: number; max: number; placeholder?: string };
  typedConfirmation?: string;
  children?: ReactNode;
  onConfirm: (note: string | null) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const blocked = typedConfirmation !== undefined && typed.trim() !== typedConfirmation;

  function close(next: boolean) {
    if (pending) return;
    if (!next) {
      setText("");
      setTyped("");
      setError(null);
      setNoteError(null);
    }
    onOpenChange(next);
  }

  async function confirm() {
    const value = text.trim();
    if (note && value.length < note.min) {
      setNoteError(`Write at least ${note.min} characters.`);
      return;
    }
    setNoteError(null);
    setError(null);
    setPending(true);
    try {
      await onConfirm(note ? value || null : null);
      setPending(false);
      close(false);
    } catch (err) {
      setPending(false);
      setError(err instanceof FormProblem ? err.message : errorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      dismissible={!pending}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)} disabled={pending}>
            Cancel
          </Button>
          <NetworkButton
            variant={destructive ? "danger" : "primary"}
            onClick={() => void confirm()}
            disabled={blocked}
            loading={pending}
            loadingLabel={pendingLabel}
          >
            {confirmLabel}
          </NetworkButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <FormAlert>{error}</FormAlert> : null}
        {children}
        {note ? (
          <FormField
            label={note.label}
            hint={note.min === 0 ? "(optional)" : undefined}
            required={note.min > 0}
            error={noteError ?? undefined}
          >
            {(c) => (
              <Textarea
                {...c}
                rows={3}
                maxLength={note.max}
                placeholder={note.placeholder}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </FormField>
        ) : null}
        {typedConfirmation !== undefined ? (
          <FormField label={`Type ${typedConfirmation} to confirm`}>
            {(c) => (
              <Input
                {...c}
                autoComplete="off"
                autoCapitalize="characters"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </FormField>
        ) : null}
      </div>
    </Dialog>
  );
}
