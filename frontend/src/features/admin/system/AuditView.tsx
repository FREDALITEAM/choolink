"use client";

import { Badge } from "@/components/ui/Badge";
import type { Column } from "@/components/ui/DataTable";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import type { AuditEntryDto } from "@/lib/api/types/admin";
import { formatDateTime } from "@/lib/format/dates";
import { cn } from "@/lib/utils";
import { useAdminGet, useAdminList } from "../data";
import {
  AdminPage,
  AdminTable,
  DetailList,
  FilterSelect,
  Filters,
  SearchFilter,
  useUrlFilters,
} from "../ui";

// mirrors AuditCategory in lib/audit/auditActions.ts
const CATEGORIES = [
  "AUTHENTICATION",
  "SECURITY",
  "ACCOUNT",
  "VENDOR",
  "MENU",
  "ORDER",
  "PAYMENT",
  "COMMUNITY",
  "PLATFORM",
  "SYSTEM",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dayIso = (date: string, addDays = 0) => {
  if (!date) return undefined;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
};

const show = (v: unknown) =>
  v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v);

/** Old and new values side by side; changed keys are marked. */
function Diff({
  before,
  after,
}: {
  before: Record<string, unknown> | null | undefined;
  after: Record<string, unknown> | null | undefined;
}) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  if (keys.length === 0)
    return <p className="text-[15px] text-ink-muted">No values were recorded for this action.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-left text-[13px]">
        <caption className="sr-only">Old and new values</caption>
        <thead className="bg-navy-50">
          <tr>
            <th scope="col" className="p-2 font-semibold">
              Field
            </th>
            <th scope="col" className="p-2 font-semibold">
              Before
            </th>
            <th scope="col" className="p-2 font-semibold">
              After
            </th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const a = show(before?.[k]);
            const b = show(after?.[k]);
            const changed = a !== b;
            return (
              <tr
                key={k}
                className={cn("border-t border-line align-top", changed && "bg-gold-100")}
              >
                <th scope="row" className="p-2 font-semibold">
                  {k}
                  {changed ? <span className="sr-only"> (changed)</span> : null}
                </th>
                <td className="p-2 break-all text-danger">{a}</td>
                <td className="p-2 break-all text-success">{b}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Entry({ id }: { id: string }) {
  const entry = useAdminGet<AuditEntryDto>(`admin/audit-logs/${id}`);
  if (entry.isPending) return <Skeleton className="h-48 rounded-xl" />;
  if (entry.isError) return <ErrorState error={entry.error} onRetry={() => void entry.refetch()} />;
  const e = entry.data;
  return (
    <div className="flex flex-col gap-4 pb-6">
      <DetailList
        rows={[
          ["When", formatDateTime(e.createdAt)],
          ["Who", e.actorName ?? e.actorType.toLowerCase()],
          ["Category", e.category],
          ["Action", e.action],
          ["Entity", [e.entityType, e.entityId].filter(Boolean).join(" · ")],
          ["Summary", e.summary],
          ["IP address", e.ipAddress],
          ["Request id", e.requestId],
        ]}
      />
      <Diff before={e.oldValues} after={e.newValues} />
    </div>
  );
}

export function AuditView() {
  const { values, page, set } = useUrlFilters([
    "category",
    "action",
    "actorUserId",
    "vendorId",
    "entityType",
    "entityId",
    "from",
    "to",
    "entry",
  ] as const);
  const idOrUndefined = (v: string) => (UUID.test(v) ? v : undefined);
  const query = useAdminList<AuditEntryDto>("admin/audit-logs", {
    category: values.category,
    action: values.action,
    actorUserId: idOrUndefined(values.actorUserId),
    vendorId: idOrUndefined(values.vendorId),
    entityType: values.entityType,
    entityId: idOrUndefined(values.entityId),
    from: dayIso(values.from),
    to: dayIso(values.to, 1),
    page,
  });
  const columns: Column<AuditEntryDto>[] = [
    {
      key: "action",
      header: "Action",
      cell: (e) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">{e.action}</span>
          <span className="line-clamp-1 text-[13px] text-ink-muted">
            {e.summary ?? e.entityType ?? ""}
          </span>
        </span>
      ),
    },
    {
      key: "category",
      header: "Category",
      cell: (e) => <Badge tone="neutral">{e.category}</Badge>,
    },
    { key: "who", header: "Who", cell: (e) => e.actorName ?? e.actorType.toLowerCase() },
    { key: "when", header: "When", cell: (e) => formatDateTime(e.createdAt) },
  ];
  const badId = ["actorUserId", "vendorId", "entityId"].some(
    (k) => values[k as "vendorId"] && !UUID.test(values[k as "vendorId"]),
  );

  return (
    <AdminPage title="Audit log" description="Who did what, and when. Newest first.">
      <Filters>
        <FilterSelect
          label="Category"
          value={values.category}
          options={CATEGORIES.map((c) => ({
            value: c,
            label: c.charAt(0) + c.slice(1).toLowerCase(),
          }))}
          onChange={(category) => set({ category })}
        />
        <SearchFilter
          label="Action"
          placeholder="e.g. vendor.approve"
          value={values.action}
          onChange={(action) => set({ action })}
        />
        <FormField label="Entity type">
          {(c) => (
            <Input
              {...c}
              placeholder="orders, vendors…"
              value={values.entityType}
              onChange={(e) => set({ entityType: e.target.value.trim() })}
            />
          )}
        </FormField>
        <FormField label="Actor id">
          {(c) => (
            <Input
              {...c}
              value={values.actorUserId}
              onChange={(e) => set({ actorUserId: e.target.value.trim() })}
            />
          )}
        </FormField>
        <FormField label="Vendor id">
          {(c) => (
            <Input
              {...c}
              value={values.vendorId}
              onChange={(e) => set({ vendorId: e.target.value.trim() })}
            />
          )}
        </FormField>
        <FormField label="Entity id">
          {(c) => (
            <Input
              {...c}
              value={values.entityId}
              onChange={(e) => set({ entityId: e.target.value.trim() })}
            />
          )}
        </FormField>
        <FormField label="From">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={values.from}
              onChange={(e) => set({ from: e.target.value })}
            />
          )}
        </FormField>
        <FormField label="To">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={values.to}
              onChange={(e) => set({ to: e.target.value })}
            />
          )}
        </FormField>
      </Filters>
      {badId ? (
        <p className="text-[13px] font-semibold text-danger">
          Ids are ignored until they are complete.
        </p>
      ) : null}
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(e) => e.id}
        onRowClick={(e) => set({ entry: e.id, page })}
        caption="Audit log"
        emptyTitle="Nothing matches"
        onPage={(p) => set({ page: p })}
      />
      <Sheet
        open={Boolean(values.entry)}
        onOpenChange={(open) => !open && set({ entry: "", page })}
        title="Audit entry"
        className="md:max-w-2xl"
      >
        {values.entry ? <Entry id={values.entry} /> : null}
      </Sheet>
    </AdminPage>
  );
}
