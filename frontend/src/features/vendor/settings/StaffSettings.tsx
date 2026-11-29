"use client";

import { useState } from "react";
import { UserMinus } from "lucide-react";
import { AccessDenied } from "@/components/shared/AccessDenied";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/Badge";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { StaffDto } from "@/lib/api/types/vendor";
import { formatDate } from "@/lib/format/dates";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";
import { useAddStaff, useRemoveStaff, useStaff } from "../hooks";

function AddStaff() {
  const { active } = useVendor();
  const add = useAddStaff(active.id);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = parseGhanaPhone(phone);
    if (!parsed.ok) {
      setError(phoneProblemMessage(parsed.problem));
      return;
    }
    setError(null);
    try {
      await add.mutateAsync(parsed.e164);
      setPhone("");
      toast.success(`${formatPhone(parsed.e164)} can now see your orders and menu.`);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? "No ChooLink account uses this number. Ask them to sign up first, then add them."
          : errorMessage(err),
      );
    }
  }

  return (
    <Card className="p-4 md:p-5">
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Add someone</h2>
        <p className="text-[15px] leading-[22px] text-ink-muted">
          Staff can run orders, the menu and the open/paused switch. They can&apos;t see payout,
          staff or change your storefront details. They need a ChooLink account first.
        </p>
        <FormField label="Their phone number" error={error ?? undefined} required>
          {(c) => <PhoneInput {...c} value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </FormField>
        <NetworkButton
          type="submit"
          className="w-fit"
          loading={add.isPending}
          loadingLabel="Adding…"
        >
          Add to staff
        </NetworkButton>
      </form>
    </Card>
  );
}

export function StaffSettings() {
  const { active } = useVendor();
  const staff = useStaff(active.id);
  const remove = useRemoveStaff(active.id);
  const [removing, setRemoving] = useState<StaffDto | null>(null);

  if (active.role !== "OWNER") {
    return <AccessDenied title="Only the owner can manage staff" />;
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <VendorPageHeader
        title="Staff"
        description="Invite trusted team members to help manage orders and keep your menu moving."
      />
      <AddStaff />
      <Card className="flex flex-col gap-2 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">People in this workspace</h2>
        {staff.isPending ? (
          <Skeleton className="h-24 rounded-lg" />
        ) : staff.isError ? (
          <ErrorState
            error={staff.error}
            onRetry={() => void staff.refetch()}
            retrying={staff.isFetching}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {staff.data.map((person) => (
              <li key={person.id} className="flex items-center gap-3 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold text-navy">{person.name}</span>
                  <span className="text-[13px] leading-[18px] text-ink-muted">
                    {person.phone ? formatPhone(person.phone) : "No phone"} · added{" "}
                    {formatDate(person.addedAt)}
                  </span>
                </div>
                <Badge tone={person.role === "OWNER" ? "gold" : "neutral"}>
                  {person.role === "OWNER" ? "Owner" : "Staff"}
                </Badge>
                {person.role === "STAFF" ? (
                  <IconButton label={`Remove ${person.name}`} onClick={() => setRemoving(person)}>
                    <UserMinus size={18} strokeWidth={1.75} />
                  </IconButton>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {staff.data && staff.data.length <= 1 ? (
          <FormAlert tone="info">It&apos;s just you for now.</FormAlert>
        ) : null}
      </Card>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.name ?? "this person"}?`}
        description="They lose access to this workspace straight away. Their customer account is not affected."
        confirmLabel="Remove"
        destructive
        loading={remove.isPending}
        loadingLabel="Removing…"
        onConfirm={() => {
          if (!removing) return;
          void remove
            .mutateAsync(removing.id)
            .then(() => setRemoving(null))
            .catch(() => undefined);
        }}
      />
    </div>
  );
}
