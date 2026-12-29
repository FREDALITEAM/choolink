"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { RateLimitNotice } from "@/components/shared/RateLimitNotice";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { AdminMessageChannel, AdminMessageDetailDto } from "@/lib/api/types/messages";
import { formatDateTime } from "@/lib/format/dates";
import { AdminPage } from "../ui";

type Delivery = {
  id?: string;
  userId?: string;
  name: string;
  groupType: string;
  vendorName?: string | null;
  channel: AdminMessageChannel;
  to: string | null;
  status: string;
  errorKind: string | null;
  reason: string | null;
  attempts: number;
  sentAt: string | null;
  smsParts: number | null;
};

const tone = (status: string) => {
  if (["SENT", "DELIVERED", "COMPLETED"].includes(status)) return "success" as const;
  if (["FAILED", "CANCELLED"].includes(status)) return "danger" as const;
  if (["SKIPPED", "PENDING", "SENDING", "QUEUED"].includes(status)) return "warning" as const;
  return "neutral" as const;
};

export function MessageDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState("");
  const [page, setPage] = useState(1);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [unknownOpen, setUnknownOpen] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionRetry, setActionRetry] = useState<number | null>(null);
  const query = useQuery({
    queryKey: ["admin", "message", id],
    queryFn: async ({ signal }) =>
      (await api.get<AdminMessageDetailDto>(`admin/messages/${id}`, { signal })).data,
    refetchInterval: (state) => (state.state.data?.status === "SENDING" ? 4_000 : false),
    refetchOnWindowFocus: true,
  });
  const deliveries = useQuery({
    queryKey: ["admin", "message-deliveries", id, channel, deliveryStatus, page],
    queryFn: ({ signal }) =>
      api.get<Delivery[]>(`admin/messages/${id}/deliveries`, {
        query: { channel, status: deliveryStatus, page, limit: 20 },
        signal,
      }),
  });
  const message = query.data;
  const deliveryColumns: Column<Delivery>[] = [
    {
      key: "name",
      header: "Person",
      cell: (row) => <span className="font-semibold">{row.name}</span>,
    },
    {
      key: "group",
      header: "Group",
      cell: (row) => (
        <span>
          {row.groupType}
          {row.vendorName ? ` · ${row.vendorName}` : ""}
        </span>
      ),
    },
    { key: "channel", header: "Channel", cell: (row) => row.channel },
    { key: "to", header: "Contact", cell: (row) => row.to ?? "—" },
    {
      key: "status",
      header: "Status",
      cell: (row) => <Badge tone={tone(row.status)}>{row.status}</Badge>,
    },
    {
      key: "failure",
      header: "Failure",
      cell: (row) => (
        <span>
          {row.errorKind ?? "—"}
          {row.reason ? ` · ${row.reason}` : ""}
        </span>
      ),
    },
    { key: "attempts", header: "Attempts", cell: (row) => row.attempts },
    {
      key: "sentAt",
      header: "Sent",
      cell: (row) => (row.sentAt ? formatDateTime(row.sentAt) : "—"),
    },
    { key: "smsParts", header: "SMS parts", cell: (row) => row.smsParts ?? "—" },
  ];

  async function cancelMessage() {
    setActionPending(true);
    setActionError(null);
    setActionNotice(null);
    setActionRetry(null);
    try {
      const result = await api.post<{ stopped?: { notSent: number; withdrawn: number } }>(
        `admin/messages/${id}/cancel`,
        { body: { reason: cancelReason.trim() || undefined } },
      );
      const stopped = result.data.stopped;
      setActionNotice(
        stopped
          ? `Sending stopped. ${stopped.notSent} not sent; ${stopped.withdrawn} withdrawn. Messages already sent cannot be recalled.`
          : "Sending stopped. Messages already sent cannot be recalled.",
      );
      setCancelOpen(false);
      setCancelReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "message", id] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "messages"] }),
      ]);
    } catch (error) {
      setActionError(errorMessage(error));
      setActionRetry(
        error instanceof ApiError && error.status === 429
          ? (error.retryAfterSeconds ?? null)
          : null,
      );
    } finally {
      setActionPending(false);
    }
  }

  async function retryFailed(includeUnknown: boolean) {
    setActionPending(true);
    setActionError(null);
    setActionNotice(null);
    setActionRetry(null);
    try {
      const result = await api.post<{ retried?: number }>(`admin/messages/${id}/retry-failed`, {
        body: includeUnknown ? { includeUnknown: true } : {},
      });
      setActionNotice(result.message || "Failed deliveries queued for retry.");
      setUnknownOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "message", id] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "messages"] }),
      ]);
    } catch (error) {
      setActionError(errorMessage(error));
      setActionRetry(
        error instanceof ApiError && error.status === 429
          ? (error.retryAfterSeconds ?? null)
          : null,
      );
    } finally {
      setActionPending(false);
    }
  }

  if (query.isError && !message) {
    return (
      <AdminPage title="Message">
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
        <RateLimitNotice error={query.error} />
      </AdminPage>
    );
  }
  if (!message) {
    return (
      <AdminPage title="Message">
        <Card className="h-40 animate-pulse bg-navy-50" />
      </AdminPage>
    );
  }

  const safeRetry =
    message.retry?.transient ??
    message.failures
      .filter((failure) => failure.kind === "TRANSIENT")
      .reduce((total, failure) => total + failure.count, 0);
  const unknownRetry =
    message.retry?.unknown ??
    message.failures
      .filter((failure) => failure.kind === "UNKNOWN")
      .reduce((total, failure) => total + failure.count, 0);
  const headline =
    message.headline ||
    message.content.email?.subject ||
    message.content.push?.title ||
    "Platform message";

  return (
    <AdminPage
      title={headline}
      description="Delivery progress and recipient details. Contacts remain masked."
      actions={
        <Link
          href="/admin/messages"
          className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 font-semibold text-navy focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          All messages
        </Link>
      }
    >
      {query.isError ? (
        <div className="flex flex-col gap-1">
          <FormAlert>{errorMessage(query.error)}</FormAlert>
          <RateLimitNotice error={query.error} />
        </div>
      ) : null}
      {actionError ? (
        <div className="flex flex-col gap-1">
          <FormAlert>{actionError}</FormAlert>
          {actionRetry !== null ? (
            <p className="text-[13px] text-ink-muted">Try again in {actionRetry} seconds.</p>
          ) : null}
        </div>
      ) : null}
      {actionNotice ? <FormAlert tone="info">{actionNotice}</FormAlert> : null}
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={message.kind === "SERVICE" ? "info" : "gold"}>
            {message.kind === "SERVICE" ? "Service" : "Promotional"}
          </Badge>
          <Badge
            tone={
              message.status === "SENDING"
                ? "warning"
                : message.status === "COMPLETED"
                  ? "success"
                  : "neutral"
            }
          >
            {message.status === "SENDING"
              ? "Sending"
              : message.status === "COMPLETED"
                ? "Completed"
                : "Cancelled"}
          </Badge>
        </div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] font-semibold text-ink-muted">Created by</dt>
            <dd>{message.createdBy?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-muted">Created</dt>
            <dd>{formatDateTime(message.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-semibold text-ink-muted">Channels</dt>
            <dd>{message.channels.join(", ")}</dd>
          </div>
        </dl>
        {message.status === "CANCELLED" ? (
          <p className="rounded-lg bg-navy-50 p-3 text-[14px] leading-5 text-ink">
            Cancelled{message.cancelledBy?.name ? ` by ${message.cancelledBy.name}` : ""}
            {message.cancelReason ? `: ${message.cancelReason}` : ""}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {message.canCancel ? (
            <Button
              variant="danger"
              onClick={() => {
                setActionError(null);
                setCancelOpen(true);
              }}
            >
              Cancel sending
            </Button>
          ) : null}
          {message.canRetry && safeRetry > 0 ? (
            <Button
              variant="outline"
              disabled={actionPending}
              onClick={() => void retryFailed(false)}
            >
              Retry failed ({safeRetry})
            </Button>
          ) : null}
          {message.canRetry && unknownRetry > 0 ? (
            <Button
              variant="outline"
              disabled={actionPending}
              onClick={() => {
                setActionError(null);
                setUnknownOpen(true);
              }}
            >
              Retry ones that may already have been delivered ({unknownRetry})
            </Button>
          ) : null}
        </div>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {message.channels.map((channelName) => {
          const progress = message.progress[channelName];
          const skipped = message.skipped[channelName] ?? [];
          const content =
            message.content[channelName.toLowerCase() as keyof typeof message.content];
          return (
            <Card key={channelName} className="flex flex-col gap-3 p-4">
              <h2 className="text-[18px] font-bold text-navy">{channelName} progress</h2>
              {progress ? (
                <dl className="grid grid-cols-2 gap-2 text-[14px] sm:grid-cols-3">
                  {(["pending", "sent", "failed", "skipped", "cancelled"] as const).map((key) => (
                    <div key={key} className="rounded-lg bg-navy-50 p-2">
                      <dt className="text-ink-muted capitalize">{key}</dt>
                      <dd className="font-bold text-navy tabular-nums">{progress[key]}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-[14px] text-ink-muted">Progress is not available.</p>
              )}
              {skipped.length ? (
                <ul className="flex flex-col gap-1 text-[13px]">
                  {skipped.map((item) => (
                    <li key={item.reason}>
                      {item.count} {item.label}
                    </li>
                  ))}
                </ul>
              ) : null}
              <details>
                <summary className="min-h-10 cursor-pointer font-semibold text-navy">
                  View {channelName.toLowerCase()} content
                </summary>
                <Card className="bg-navy-50 p-3 text-[14px] leading-5 whitespace-pre-wrap">
                  {content
                    ? Object.entries(content)
                        .filter(([, value]) => value)
                        .map(([key, value]) => `${key}: ${value}`)
                        .join("\n\n")
                    : "No saved content."}
                </Card>
              </details>
            </Card>
          );
        })}
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-[18px] font-bold text-navy">Audience</h2>
        <ul className="flex flex-col gap-3">
          {message.audience.map((entry) => {
            const names = message.pickedNames?.[entry.type] ?? [];
            const allCount = entry.ids?.length ?? 0;
            return (
              <li key={entry.type} className="text-[14px] leading-5 text-ink">
                <strong>{entry.type}</strong>:{" "}
                {entry.mode === "ALL" ? "All eligible recipients" : `${allCount} selected`}
                {entry.statuses?.length ? ` · ${entry.statuses.join(", ")}` : ""}
                {entry.includeStaff ? " · includes store staff" : ""}
                {names.length ? (
                  <p className="mt-1 text-ink-muted">
                    {names.slice(0, 20).join(", ")}
                    {allCount > names.length ? ` and ${allCount - names.length} more` : ""}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>

      {message.waiting.length > 0 && message.status === "SENDING" ? (
        <Card className="flex flex-col gap-2 border-warning/30 bg-warning-50 p-4">
          <h2 className="font-bold text-warning">Waiting</h2>
          {message.waiting.map((item, index) => (
            <p key={`${item.reason}-${index}`} className="text-[14px] leading-5 text-warning">
              {item.reason} ({item.count}); it retries automatically.
            </p>
          ))}
        </Card>
      ) : null}

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-[18px] font-bold text-navy">Grouped delivery failures</h2>
        <p className="text-[13px] leading-5 text-ink-muted">
          Permanent means the address or number does not work. Transient means delivery gave up
          after 5 tries. Unknown means the provider did not answer; the message may have been
          delivered, so it was not retried automatically.
        </p>
        {message.failures.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {message.failures.map((failure, index) => (
              <li
                key={`${failure.channel}-${failure.kind}-${index}`}
                className="flex flex-wrap justify-between gap-2 py-2 text-[14px]"
              >
                <span>
                  <strong>
                    {failure.channel} · {failure.kind}
                  </strong>
                  : {failure.reason}
                </span>
                <span className="font-semibold">{failure.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-ink-muted">No grouped failures.</p>
        )}
      </Card>

      {message.devices ? (
        <Card className="flex flex-col gap-2 p-4">
          <h2 className="text-[18px] font-bold text-navy">Phone notifications</h2>
          <p className="text-[14px] text-ink">
            Queued {message.devices.queued} · sent {message.devices.sent} · failed{" "}
            {message.devices.failed} · skipped {message.devices.skipped}
          </p>
          <p className="text-[13px] text-ink-muted">
            Sent means handed to the provider, not that it was read.
          </p>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4 p-4">
        <div>
          <h2 className="text-[18px] font-bold text-navy">Deliveries</h2>
          <p className="mt-1 text-[13px] text-ink-muted">
            Recipient contacts are intentionally masked.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex min-w-36 flex-col gap-1 text-[13px] font-semibold text-ink-muted">
            Channel
            <Select
              value={channel || "ALL"}
              onValueChange={(value) => {
                setChannel(value === "ALL" ? "" : value);
                setPage(1);
              }}
              options={[
                { value: "ALL", label: "All channels" },
                ...message.channels.map((value) => ({ value, label: value })),
              ]}
            />
          </label>
          <label className="flex min-w-36 flex-col gap-1 text-[13px] font-semibold text-ink-muted">
            Status
            <Select
              value={deliveryStatus || "ALL"}
              onValueChange={(value) => {
                setDeliveryStatus(value === "ALL" ? "" : value);
                setPage(1);
              }}
              options={[
                { value: "ALL", label: "All statuses" },
                ...["PENDING", "SENDING", "SENT", "FAILED", "SKIPPED", "CANCELLED"].map(
                  (value) => ({ value, label: value }),
                ),
              ]}
            />
          </label>
        </div>
        {deliveries.isError && !deliveries.data ? (
          <div className="flex flex-col gap-2">
            <ErrorState
              error={deliveries.error}
              onRetry={() => void deliveries.refetch()}
              retrying={deliveries.isFetching}
            />
            <RateLimitNotice error={deliveries.error} />
          </div>
        ) : (
          <>
            {deliveries.isError ? (
              <div className="flex flex-col gap-1">
                <FormAlert>{errorMessage(deliveries.error)}</FormAlert>
                <RateLimitNotice error={deliveries.error} />
              </div>
            ) : null}
            <DataTable
              caption="Message deliveries"
              columns={deliveryColumns}
              rows={deliveries.data?.data ?? []}
              getRowId={(row) =>
                row.id ??
                row.userId ??
                `${row.name}-${row.groupType}-${row.channel}-${row.to ?? ""}`
              }
              loading={deliveries.isPending}
              empty={
                <EmptyState
                  title="No deliveries found"
                  description="Try changing the channel or status filters."
                />
              }
            />
            {deliveries.data?.meta?.totalPages && deliveries.data.meta.totalPages > 1 ? (
              <Pagination
                meta={{
                  page: deliveries.data.meta.page ?? page,
                  totalPages: deliveries.data.meta.totalPages,
                  total: deliveries.data.meta.total ?? 0,
                }}
                disabled={deliveries.isFetching}
                onPageChange={setPage}
              />
            ) : null}
          </>
        )}
      </Card>

      <Dialog
        open={cancelOpen}
        onOpenChange={(open) => {
          if (!actionPending) setCancelOpen(open);
        }}
        title="Cancel sending?"
        description="Messages already sent cannot be recalled. This stops future delivery attempts."
        footer={
          <>
            <Button variant="outline" disabled={actionPending} onClick={() => setCancelOpen(false)}>
              Keep sending
            </Button>
            <NetworkButton
              variant="danger"
              loading={actionPending}
              onClick={() => void cancelMessage()}
            >
              Cancel sending
            </NetworkButton>
          </>
        }
      >
        <FormField label="Reason" hint="Optional" help="Maximum 300 characters.">
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={300}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
            />
          )}
        </FormField>
        {actionError ? (
          <div className="flex flex-col gap-1">
            <FormAlert>{actionError}</FormAlert>
            {actionRetry !== null ? (
              <p className="text-[13px] text-ink-muted">Try again in {actionRetry} seconds.</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
      <Dialog
        open={unknownOpen}
        onOpenChange={(open) => {
          if (!actionPending) setUnknownOpen(open);
        }}
        title="Retry deliveries with unknown outcomes?"
        description="Some people may get this message twice because the provider may already have delivered the first attempt."
        footer={
          <>
            <Button
              variant="outline"
              disabled={actionPending}
              onClick={() => setUnknownOpen(false)}
            >
              Do not retry
            </Button>
            <NetworkButton
              variant="danger"
              loading={actionPending}
              onClick={() => void retryFailed(true)}
            >
              Retry possibly delivered
            </NetworkButton>
          </>
        }
      >
        <p className="text-[14px] leading-5 text-ink">
          Only continue if you accept the possibility of duplicate delivery.
        </p>
        {actionError ? (
          <div className="flex flex-col gap-1">
            <FormAlert>{actionError}</FormAlert>
            {actionRetry !== null ? (
              <p className="text-[13px] text-ink-muted">Try again in {actionRetry} seconds.</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </AdminPage>
  );
}
