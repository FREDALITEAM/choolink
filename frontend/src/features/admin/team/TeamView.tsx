"use client";

import { Fragment, useState } from "react";
import { Check, Minus } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import type { Column } from "@/components/ui/DataTable";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import type { AdminUserDto, PermissionDto, RoleDto } from "@/lib/api/types/admin";
import { formatDateTime } from "@/lib/format/dates";
import { parseGhanaPhone } from "@/lib/format/phone";
import { useAdmin } from "../AdminContext";
import { useAdminGet, useAdminList, useAdminWrite } from "../data";
import { roleLabel } from "../users/UsersViews";
import { ActionDialog, AdminPage, AdminTable, FormProblem, useUrlFilters } from "../ui";

function RolePicker({
  roles,
  selected,
  onChange,
}: {
  roles: RoleDto[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[15px] font-semibold text-navy">Roles</legend>
      {roles
        .filter((r) => r.isActive)
        .map((r) => (
          <Checkbox
            key={r.id}
            checked={selected.includes(r.id)}
            onCheckedChange={(on) =>
              onChange(on ? [...selected, r.id] : selected.filter((x) => x !== r.id))
            }
            description={r.description ?? `${r.permissions.length} permissions`}
          >
            {r.name}
          </Checkbox>
        ))}
    </fieldset>
  );
}

function Invite({
  roles,
  open,
  onOpenChange,
}: {
  roles: RoleDto[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const write = useAdminWrite();
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "" });
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...form, [key]: e.target.value }),
  });
  return (
    <ActionDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setForm({ firstName: "", lastName: "", email: "", phone: "" });
          setRoleIds([]);
        }
        onOpenChange(o);
      }}
      title="Invite an administrator"
      description="They get an email with a link to set their own password. The link expires."
      confirmLabel="Send invitation"
      pendingLabel="Inviting…"
      onConfirm={async () => {
        if (form.firstName.trim().length < 1 || form.lastName.trim().length < 1)
          throw new FormProblem("Enter their first and last name.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()))
          throw new FormProblem("Enter a valid email address.");
        let phone: string | null = null;
        if (form.phone.trim()) {
          const parsed = parseGhanaPhone(form.phone);
          if (!parsed.ok) throw new FormProblem("Enter a Ghana phone number, or leave it empty.");
          phone = parsed.e164;
        }
        if (roleIds.length === 0) throw new FormProblem("Choose at least one role.");
        return write.mutateAsync({
          method: "post",
          path: "admin/admins",
          body: {
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            email: form.email.trim(),
            phone,
            roleIds,
          },
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="First name" required>
          {(c) => <Input {...c} autoComplete="off" {...field("firstName")} />}
        </FormField>
        <FormField label="Last name" required>
          {(c) => <Input {...c} autoComplete="off" {...field("lastName")} />}
        </FormField>
      </div>
      <FormField label="Email" required>
        {(c) => <Input {...c} type="email" autoComplete="off" {...field("email")} />}
      </FormField>
      <FormField label="Phone" hint="(optional)">
        {(c) => <PhoneInput {...c} {...field("phone")} />}
      </FormField>
      <RolePicker roles={roles} selected={roleIds} onChange={setRoleIds} />
    </ActionDialog>
  );
}

function Reference({ roles }: { roles: RoleDto[] }) {
  const permissions = useAdminGet<PermissionDto[]>("admin/permissions");
  if (permissions.isPending) return <Skeleton className="h-64 rounded-xl" />;
  if (permissions.isError)
    return <ErrorState error={permissions.error} onRetry={() => void permissions.refetch()} />;
  const groups = [...new Map(permissions.data.map((p) => [p.group, p.groupLabel]))];
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
        <caption className="sr-only">Permissions by role</caption>
        <thead className="bg-navy-50">
          <tr>
            <th scope="col" className="p-3 font-semibold text-navy">
              Permission
            </th>
            {roles.map((r) => (
              <th key={r.id} scope="col" className="p-3 text-center font-semibold text-navy">
                {r.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(([group, label]) => (
            <Fragment key={group}>
              <tr className="border-t border-line bg-canvas">
                <th
                  scope="colgroup"
                  colSpan={roles.length + 1}
                  className="p-2 px-3 text-[13px] font-bold text-ink-muted uppercase"
                >
                  {label}
                </th>
              </tr>
              {permissions.data
                .filter((p) => p.group === group)
                .map((p) => (
                  <tr key={p.code} className="border-t border-line">
                    <th scope="row" className="p-3 font-normal">
                      {p.name}
                    </th>
                    {roles.map((r) => (
                      <td key={r.id} className="p-3 text-center">
                        {r.permissions.includes(p.code) ? (
                          <Check size={18} className="inline text-success" aria-label="Yes" />
                        ) : (
                          <Minus size={18} className="inline text-ink-muted" aria-label="No" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TeamView() {
  const me = useAdmin();
  const { page, set } = useUrlFilters([] as const);
  const admins = useAdminList<AdminUserDto>("admin/users", { kind: "admin", page });
  const roles = useAdminGet<RoleDto[]>("admin/roles");
  const write = useAdminWrite();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<{ user: AdminUserDto; roleIds: string[] } | null>(null);
  const [resending, setResending] = useState<AdminUserDto | null>(null);
  const roleList = roles.data ?? [];
  const idsFor = (u: AdminUserDto) =>
    roleList.filter((r) => u.roles.includes(r.code)).map((r) => r.id);

  const columns: Column<AdminUserDto>[] = [
    {
      key: "name",
      header: "Administrator",
      cell: (u) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">
            {u.firstName} {u.lastName}
            {u.id === me.id ? " (you)" : ""}
          </span>
          <span className="text-[13px] text-ink-muted">{u.email}</span>
        </span>
      ),
    },
    {
      key: "roles",
      header: "Roles",
      cell: (u) => (
        <span className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <Badge key={r} tone="gold">
              {roleLabel(r)}
            </Badge>
          ))}
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (u) => <StatusBadge kind="user" status={u.status} /> },
    {
      key: "last",
      header: "Last sign-in",
      cell: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"),
      hideOnMobile: true,
    },
    {
      key: "actions",
      header: "Actions",
      cell: (u) => (
        <span className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!roles.data}
            onClick={() => setEditing({ user: u, roleIds: idsFor(u) })}
          >
            Edit roles
          </Button>
          {u.status === "PENDING_ACTIVATION" ? (
            <Button size="sm" variant="secondary" onClick={() => setResending(u)}>
              Resend link
            </Button>
          ) : null}
        </span>
      ),
    },
  ];

  const list = (
    <AdminTable
      query={admins}
      columns={columns}
      getRowId={(u) => u.id}
      caption="Administrators"
      emptyTitle="No administrators"
      onPage={(p) => set({ page: p })}
    />
  );

  return (
    <AdminPage
      title="Team"
      description="Administrators and what their roles allow."
      actions={
        <Button onClick={() => setInviting(true)} disabled={!roles.data}>
          Invite administrator
        </Button>
      }
    >
      <Tabs
        label="Team sections"
        items={[
          { value: "admins", label: "Administrators", content: list },
          {
            value: "roles",
            label: "Roles and permissions",
            content: roles.isError ? (
              <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />
            ) : (
              <Reference roles={roleList} />
            ),
          },
        ]}
      />
      {roles.data ? <Invite roles={roles.data} open={inviting} onOpenChange={setInviting} /> : null}
      <ActionDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={`Roles for ${editing?.user.firstName ?? ""} ${editing?.user.lastName ?? ""}`}
        description="Removing every role takes away console access; the person keeps their customer account."
        confirmLabel="Save roles"
        onConfirm={() =>
          write.mutateAsync({
            method: "put",
            path: `admin/admins/${editing?.user.id}/roles`,
            body: { roleIds: editing?.roleIds ?? [] },
          })
        }
      >
        {editing ? (
          <Card className="p-3">
            <RolePicker
              roles={roleList}
              selected={editing.roleIds}
              onChange={(roleIds) => setEditing({ ...editing, roleIds })}
            />
          </Card>
        ) : null}
      </ActionDialog>
      <ActionDialog
        open={resending !== null}
        onOpenChange={(open) => !open && setResending(null)}
        title="Send a new activation link?"
        description={`The old link stops working. The new one goes to ${resending?.email ?? "their email"}.`}
        confirmLabel="Send new link"
        onConfirm={() =>
          write.mutateAsync({
            method: "post",
            path: `admin/admins/${resending?.id}/resend-activation`,
          })
        }
      />
    </AdminPage>
  );
}
