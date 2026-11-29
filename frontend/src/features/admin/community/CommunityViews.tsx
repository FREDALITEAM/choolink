"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type {
  AdminCommunityDetailDto,
  AdminCommunityDto,
  CommunityReportDto,
} from "@/lib/api/types/admin";
import { formatDateTime } from "@/lib/format/dates";
import { formatGhs } from "@/lib/format/money";
import { useAdminGet, useAdminList, useAdminWrite } from "../data";
import {
  ActionDialog,
  AdminPage,
  AdminTable,
  DetailList,
  FilterSelect,
  Filters,
  useUrlFilters,
} from "../ui";

const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function CommunityList() {
  const router = useRouter();
  const { values, page, set } = useUrlFilters(["status", "moderation"] as const);
  const query = useAdminList<AdminCommunityDto>("admin/community", { ...values, page });
  const columns: Column<AdminCommunityDto>[] = [
    {
      key: "who",
      header: "Request",
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">{r.displayName ?? "Someone"}</span>
          <span className="line-clamp-1 text-[13px] text-ink-muted">
            {r.mealSummary} · {r.vendor.name}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => <StatusBadge kind="community" status={r.status} />,
    },
    {
      key: "moderation",
      header: "Moderation",
      cell: (r) => <StatusBadge kind="moderation" status={r.moderationStatus} />,
    },
    { key: "reports", header: "Reports", cell: (r) => r.reportCount, align: "right" },
    {
      key: "amount",
      header: "Amount",
      cell: (r) => formatGhs(r.targetGhs),
      align: "right",
      hideOnMobile: true,
    },
    {
      key: "created",
      header: "Posted",
      cell: (r) => formatDateTime(r.createdAt),
      hideOnMobile: true,
    },
  ];
  return (
    <AdminPage
      title="Community"
      description="Public meal requests. Hidden ones (by reports) come first."
      actions={
        <Button asChild variant="outline">
          <Link href={"/admin/community/reports" as Route}>Open reports</Link>
        </Button>
      }
    >
      <Filters>
        <FilterSelect
          label="Status"
          value={values.status}
          options={["OPEN", "FUNDED", "EXPIRED", "CANCELLED", "CLOSED"].map((s) => ({
            value: s,
            label: title(s),
          }))}
          onChange={(status) => set({ status })}
        />
        <FilterSelect
          label="Moderation"
          value={values.moderation}
          options={["VISIBLE", "HIDDEN_BY_REPORTS", "REMOVED"].map((s) => ({
            value: s,
            label: title(s),
          }))}
          onChange={(moderation) => set({ moderation })}
        />
      </Filters>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(r) => r.id}
        onRowClick={(r) => router.push(`/admin/community/${r.id}` as Route)}
        caption="Community requests"
        emptyTitle="No requests match"
        onPage={(p) => set({ page: p })}
      />
    </AdminPage>
  );
}

export function CommunityReports() {
  const router = useRouter();
  const { page, set } = useUrlFilters([] as const);
  const query = useAdminList<CommunityReportDto>("admin/community/reports", { page });
  const columns: Column<CommunityReportDto>[] = [
    {
      key: "who",
      header: "Request",
      cell: (r) => <span className="font-semibold text-navy">{r.displayName ?? "Someone"}</span>,
    },
    {
      key: "reason",
      header: "Reason",
      cell: (r) => (
        <span className="flex flex-col">
          <span>{title(r.reason)}</span>
          {r.details ? <span className="text-[13px] text-ink-muted">{r.details}</span> : null}
        </span>
      ),
    },
    { key: "count", header: "Reports on it", cell: (r) => r.reportCount, align: "right" },
    {
      key: "moderation",
      header: "Moderation",
      cell: (r) => <StatusBadge kind="moderation" status={r.moderationStatus} />,
    },
    { key: "at", header: "Reported", cell: (r) => formatDateTime(r.createdAt), hideOnMobile: true },
  ];
  return (
    <AdminPage
      title="Open reports"
      description="Reports nobody has handled yet. Hiding, restoring or removing a request closes its reports."
      actions={
        <Link
          href={"/admin/community" as Route}
          className="text-[15px] font-semibold text-navy hover:underline"
        >
          ← All requests
        </Link>
      }
    >
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(r) => r.id}
        onRowClick={(r) => router.push(`/admin/community/${r.communityRequestId}` as Route)}
        caption="Open community reports"
        emptyTitle="No open reports"
        onPage={(p) => set({ page: p })}
      />
    </AdminPage>
  );
}

type Action = "hide" | "restore" | "remove";
const ACTIONS: Record<
  Action,
  { label: string; title: string; description: string; destructive?: boolean }
> = {
  hide: {
    label: "Hide",
    title: "Hide this request?",
    description:
      "It leaves the public feed until it is restored. The requester is told with your note.",
  },
  restore: {
    label: "Restore",
    title: "Restore this request?",
    description: "It returns to the feed and its open reports are dismissed.",
  },
  remove: {
    label: "Remove",
    title: "Remove this request for good?",
    description:
      "It leaves the feed permanently. If nobody has paid, the order is cancelled. The requester is told with your note.",
    destructive: true,
  },
};

export function CommunityDetail({ id }: { id: string }) {
  const query = useAdminGet<AdminCommunityDetailDto>(`admin/community/${id}`);
  const write = useAdminWrite();
  const [action, setAction] = useState<Action | null>(null);

  if (query.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState headingLevel={1} title="We can't find this request" />;
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const r = query.data;
  const available: Action[] =
    r.moderationStatus === "VISIBLE"
      ? ["hide", "remove"]
      : r.moderationStatus === "HIDDEN_BY_REPORTS"
        ? ["restore", "remove"]
        : ["restore"];

  return (
    <AdminPage
      title={`${r.displayName ?? "Someone"}'s request`}
      description={`${r.mealSummary} · ${r.vendor.name}`}
      actions={
        <Link
          href={"/admin/community" as Route}
          className="text-[15px] font-semibold text-navy hover:underline"
        >
          ← All requests
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="community" status={r.status} />
        <StatusBadge kind="moderation" status={r.moderationStatus} />
      </div>
      <div className="flex flex-wrap gap-2 rounded-xl border border-line bg-white p-3">
        {available.map((a) => (
          <Button
            key={a}
            variant={ACTIONS[a].destructive ? "danger" : "outline"}
            onClick={() => setAction(a)}
          >
            {ACTIONS[a].label}
          </Button>
        ))}
      </div>
      {r.moderationNote ? (
        <FormAlert tone="info">Moderation note: {r.moderationNote}</FormAlert>
      ) : null}
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        {r.story ? (
          <p className="text-[15px] leading-[22px] text-ink">&ldquo;{r.story}&rdquo;</p>
        ) : null}
        <DetailList
          rows={[
            ["Amount", formatGhs(r.targetGhs)],
            ["Funded", formatGhs(r.fundedGhs)],
            ["Posted", formatDateTime(r.createdAt)],
            ["Expires", formatDateTime(r.expiresAt)],
            [
              "Order",
              <Link key="o" className="underline" href={`/admin/orders/${r.orderId}` as Route}>
                Open order
              </Link>,
            ],
            [
              "Requester",
              <Link
                key="u"
                className="underline"
                href={`/admin/users/${r.requesterUserId}` as Route}
              >
                Open account
              </Link>,
            ],
          ]}
        />
      </Card>
      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Reports ({r.reports.length})</h2>
        {r.reports.length === 0 ? (
          <p className="text-[15px] text-ink-muted">No reports.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-[15px]">
            {r.reports.map((rep) => (
              <li key={rep.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span className="font-semibold">{title(rep.reason)}</span>
                  {rep.details ? <span>{rep.details}</span> : null}
                  <span className="text-[13px] text-ink-muted">
                    {rep.reporter} · {formatDateTime(rep.createdAt)}
                  </span>
                </span>
                <StatusBadge kind="report" status={rep.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Payments toward it</h2>
        {r.contributions.length === 0 ? (
          <p className="text-[15px] text-ink-muted">Nobody has paid yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-[15px]">
            {r.contributions.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span className="font-semibold">
                    {c.isAnonymous ? "Anonymous" : (c.displayName ?? "Someone")}
                  </span>
                  <span className="text-[13px] text-ink-muted">
                    {c.reference}
                    {c.paidAt ? ` · ${formatDateTime(c.paidAt)}` : ""}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatGhs(c.amountGhs)}</span>
                  <StatusBadge kind="contribution" status={c.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {action ? (
        <ActionDialog
          open
          onOpenChange={(open) => !open && setAction(null)}
          title={ACTIONS[action].title}
          description={ACTIONS[action].description}
          confirmLabel={ACTIONS[action].label}
          destructive={ACTIONS[action].destructive}
          note={{ label: "Note (the requester sees it)", min: 5, max: 500 }}
          onConfirm={(note) =>
            write.mutateAsync({
              method: "post",
              path: `admin/community/${r.id}/moderate`,
              body: { action, note },
              fallback:
                action === "restore"
                  ? "Request restored."
                  : action === "hide"
                    ? "Request hidden."
                    : "Request removed.",
            })
          }
        />
      ) : null}
    </AdminPage>
  );
}
