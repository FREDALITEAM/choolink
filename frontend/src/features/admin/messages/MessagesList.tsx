"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { RateLimitNotice } from "@/components/shared/RateLimitNotice";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { api } from "@/lib/api/client";
import type { AdminMessageDto } from "@/lib/api/types/messages";
import { formatDateTime } from "@/lib/format/dates";
import { useUrlFilters } from "../ui";
import { AdminPage } from "../ui";

const statusTone = {
  SENDING: "warning",
  COMPLETED: "success",
  CANCELLED: "neutral",
} as const;

function Progress({ total, sent, failed }: { total: number; sent: number; failed: number }) {
  const percent = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
  return (
    <div className="min-w-24">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-navy-100"
        role="progressbar"
        aria-label={`${sent} of ${total} sent`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={sent}
      >
        <span className="block h-full rounded-full bg-success" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1 text-[12px] text-ink-muted tabular-nums">
        {sent} / {total}
        {failed > 0 ? (
          <span className="ml-1 font-semibold text-danger">· {failed} failed</span>
        ) : null}
      </p>
    </div>
  );
}

export function MessagesList() {
  const router = useRouter();
  const { values, page, set } = useUrlFilters(["status", "kind"] as const);
  const query = useQuery({
    queryKey: ["admin", "messages", values.status, values.kind, page],
    queryFn: async ({ signal }) =>
      api.get<AdminMessageDto[]>("admin/messages", {
        query: { status: values.status, kind: values.kind, page, limit: 20 },
        signal,
      }),
    refetchInterval: (state) =>
      typeof document !== "undefined" &&
      document.visibilityState === "visible" &&
      state.state.data?.data.some((message) => message.status === "SENDING")
        ? 5_000
        : false,
    refetchOnWindowFocus: true,
  });
  const columns: Column<AdminMessageDto>[] = [
    {
      key: "headline",
      header: "Message",
      cell: (message) => (
        <span className="flex flex-col gap-1">
          <span className="font-semibold text-navy">{message.headline}</span>
          <span className="text-[13px] text-ink-muted">
            {message.createdBy?.name ?? "—"} · {formatDateTime(message.createdAt)}
          </span>
        </span>
      ),
    },
    {
      key: "kind",
      header: "Kind",
      cell: (message) => (
        <Badge tone={message.kind === "SERVICE" ? "info" : "gold"}>
          {message.kind === "SERVICE" ? "Service" : "Promotional"}
        </Badge>
      ),
    },
    {
      key: "channels",
      header: "Channels",
      cell: (message) => message.channels.join(", "),
    },
    {
      key: "recipients",
      header: "Recipients",
      cell: (message) => message.recipientCount.toLocaleString(),
    },
    {
      key: "progress",
      header: "Progress",
      cell: (message) => (
        <div className="flex flex-col gap-2">
          {message.channels.map((channel) => {
            const progress = message.progress[channel];
            return progress ? (
              <div key={channel} className="flex items-center gap-2">
                <span className="w-12 text-[11px] font-semibold text-ink-muted">{channel}</span>
                <Progress total={progress.total} sent={progress.sent} failed={progress.failed} />
              </div>
            ) : null;
          })}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (message) => (
        <Badge tone={statusTone[message.status]}>
          {message.status === "SENDING"
            ? "Sending"
            : message.status === "COMPLETED"
              ? "Completed"
              : "Cancelled"}
        </Badge>
      ),
    },
  ];

  return (
    <AdminPage
      title="Messages"
      description="Review messages sent by the platform and track delivery progress."
      actions={
        <Button
          onClick={() => {
            const session =
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            router.push(`/admin/messages/new?compose=${session}` as Route);
          }}
        >
          New message
        </Button>
      }
    >
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <label className="flex min-w-40 flex-col gap-1 text-[13px] font-semibold text-ink-muted">
          Status
          <Select
            value={values.status || "ALL"}
            onValueChange={(value) => set({ status: value === "ALL" ? "" : value })}
            options={[
              { value: "ALL", label: "All statuses" },
              { value: "SENDING", label: "Sending" },
              { value: "COMPLETED", label: "Completed" },
              { value: "CANCELLED", label: "Cancelled" },
            ]}
          />
        </label>
        <label className="flex min-w-40 flex-col gap-1 text-[13px] font-semibold text-ink-muted">
          Kind
          <Select
            value={values.kind || "ALL"}
            onValueChange={(value) => set({ kind: value === "ALL" ? "" : value })}
            options={[
              { value: "ALL", label: "All kinds" },
              { value: "SERVICE", label: "Service" },
              { value: "PROMOTIONAL", label: "Promotional" },
            ]}
          />
        </label>
      </Card>
      {query.isError && !query.data ? (
        <div className="flex flex-col gap-2">
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
          <RateLimitNotice error={query.error} />
        </div>
      ) : (
        <>
          {query.isError ? (
            <div className="flex flex-col gap-1">
              <p role="alert" className="rounded-lg bg-danger-50 px-3 py-2 text-[14px] text-danger">
                {query.error instanceof Error ? query.error.message : "Could not refresh messages."}
              </p>
              <RateLimitNotice error={query.error} />
            </div>
          ) : null}
          <DataTable
            caption="Platform messages"
            columns={columns}
            rows={query.data?.data ?? []}
            getRowId={(message) => message.id}
            onRowClick={(message) => router.push(`/admin/messages/${message.id}` as Route)}
            loading={query.isPending}
            empty={
              <EmptyState
                title="No messages yet"
                description="Messages you send will appear here."
              />
            }
          />
          {query.data?.meta?.totalPages && query.data.meta.totalPages > 1 ? (
            <Pagination
              meta={{
                page: query.data.meta.page ?? page,
                totalPages: query.data.meta.totalPages,
                total: query.data.meta.total ?? 0,
              }}
              disabled={query.isFetching}
              onPageChange={(nextPage) => set({ page: nextPage })}
            />
          ) : null}
        </>
      )}
    </AdminPage>
  );
}
