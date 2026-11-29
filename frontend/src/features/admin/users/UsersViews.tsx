"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError } from "@/lib/api/errors";
import type { AdminUserDto } from "@/lib/api/types/admin";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatPhone } from "@/lib/format/phone";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminList, useAdminWrite } from "../data";
import {
  ActionDialog,
  AdminPage,
  AdminTable,
  DetailList,
  FilterSelect,
  Filters,
  SearchFilter,
  useUrlFilters,
} from "../ui";

export const roleLabel = (code: string) =>
  code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");

export function UsersList() {
  const router = useRouter();
  const { values, page, set } = useUrlFilters(["kind", "status", "search"] as const);
  const query = useAdminList<AdminUserDto>("admin/users", { ...values, page });
  const columns: Column<AdminUserDto>[] = [
    {
      key: "name",
      header: "Person",
      cell: (u) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">
            {u.firstName} {u.lastName}
          </span>
          <span className="text-[13px] text-ink-muted">
            {[u.phone ? formatPhone(u.phone) : null, u.email].filter(Boolean).join(" · ")}
          </span>
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (u) => <StatusBadge kind="user" status={u.status} /> },
    {
      key: "kind",
      header: "Kind",
      cell: (u) => (u.roles.length ? "Administrator" : u.vendors.length ? "Vendor" : "Customer"),
    },
    {
      key: "orders",
      header: "Paid orders",
      cell: (u) => u.paidOrders,
      align: "right",
      hideOnMobile: true,
    },
    { key: "joined", header: "Joined", cell: (u) => formatDate(u.createdAt), hideOnMobile: true },
  ];
  return (
    <AdminPage title="Users">
      <Filters>
        <SearchFilter
          label="Search"
          placeholder="Name, phone or email"
          value={values.search}
          onChange={(search) => set({ search })}
        />
        <FilterSelect
          label="Kind"
          value={values.kind}
          options={[
            { value: "customer", label: "Customers" },
            { value: "vendor", label: "Vendors" },
            { value: "admin", label: "Administrators" },
          ]}
          onChange={(kind) => set({ kind })}
        />
        <FilterSelect
          label="Status"
          value={values.status}
          options={["ACTIVE", "PENDING_VERIFICATION", "PENDING_ACTIVATION", "DEACTIVATED"].map(
            (s) => ({ value: s, label: roleLabel(s) }),
          )}
          onChange={(status) => set({ status })}
        />
      </Filters>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(u) => u.id}
        onRowClick={(u) => router.push(`/admin/users/${u.id}` as Route)}
        caption="Users"
        emptyTitle="No one matches"
        onPage={(p) => set({ page: p })}
      />
    </AdminPage>
  );
}

export function UserDetail({ id }: { id: string }) {
  const me = useAdmin();
  const query = useAdminGet<AdminUserDto>(`admin/users/${id}`);
  const write = useAdminWrite();
  const [dialog, setDialog] = useState<"deactivate" | "reactivate" | null>(null);

  if (query.isPending) return <Skeleton className="h-64 rounded-xl" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState headingLevel={1} title="We can't find this account" />;
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const u = query.data;
  const manage = hasPermission(me.permissions, Permission.USERS_MANAGE) && u.id !== me.id;

  return (
    <AdminPage
      title={`${u.firstName} ${u.lastName}`}
      actions={
        <Link
          href={"/admin/users" as Route}
          className="text-[15px] font-semibold text-navy hover:underline"
        >
          ← All users
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="user" status={u.status} />
        {u.roles.map((r) => (
          <Badge key={r} tone="gold">
            {roleLabel(r)}
          </Badge>
        ))}
      </div>
      {u.statusReason ? <FormAlert tone="info">Reason: {u.statusReason}</FormAlert> : null}
      {manage ? (
        <div className="flex flex-wrap gap-2">
          {u.status === "ACTIVE" ? (
            <Button variant="danger" onClick={() => setDialog("deactivate")}>
              Deactivate account
            </Button>
          ) : null}
          {u.status === "DEACTIVATED" ? (
            <Button variant="outline" onClick={() => setDialog("reactivate")}>
              Reactivate account
            </Button>
          ) : null}
        </div>
      ) : null}
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <DetailList
          rows={[
            [
              "Phone",
              u.phone
                ? `${formatPhone(u.phone)}${u.phoneVerified ? " (confirmed)" : " (not confirmed)"}`
                : null,
            ],
            ["Email", u.email],
            ["Joined", formatDateTime(u.createdAt)],
            ["Last sign-in", u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"],
            [
              "Paid orders",
              u.paidOrders > 0 ? (
                <Link
                  key="o"
                  className="underline"
                  href={`/admin/orders?customerId=${u.id}` as Route}
                >
                  {u.paidOrders} · open
                </Link>
              ) : (
                "0"
              ),
            ],
            [
              "Vendor workspaces",
              u.vendors.length
                ? u.vendors.map((v, i) => (
                    <span key={v.vendorId}>
                      {i > 0 ? ", " : ""}
                      <Link className="underline" href={`/admin/vendors/${v.vendorId}` as Route}>
                        {v.role === "OWNER" ? "Owner" : "Staff"}
                      </Link>
                    </span>
                  ))
                : null,
            ],
          ]}
        />
      </Card>
      <ActionDialog
        open={dialog === "deactivate"}
        onOpenChange={(open) => setDialog(open ? "deactivate" : null)}
        title="Deactivate this account?"
        description="They are signed out everywhere and cannot sign in until reactivated."
        confirmLabel="Deactivate"
        destructive
        note={{ label: "Reason", min: 3, max: 300 }}
        onConfirm={(reason) =>
          write.mutateAsync({
            method: "post",
            path: `admin/users/${u.id}/deactivate`,
            body: { reason },
          })
        }
      />
      <ActionDialog
        open={dialog === "reactivate"}
        onOpenChange={(open) => setDialog(open ? "reactivate" : null)}
        title="Reactivate this account?"
        description="They can sign in again."
        confirmLabel="Reactivate"
        onConfirm={() =>
          write.mutateAsync({ method: "post", path: `admin/users/${u.id}/reactivate` })
        }
      />
    </AdminPage>
  );
}
