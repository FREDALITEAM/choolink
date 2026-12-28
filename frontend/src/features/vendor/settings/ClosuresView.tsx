"use client";

import { useState } from "react";
import { CalendarDays, Clock3, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { VendorClosureDto } from "@/lib/api/types/vendor";
import { toast } from "@/lib/toast";
import { useVendor } from "../VendorContext";

const queryKey = (vendorId: string) => ["vendor", vendorId, "closures"] as const;

function dateInGhana(date: Date) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function showDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-GH", {
    timeZone: "Africa/Accra",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function ClosuresView() {
  const { active } = useVendor();
  const queryClient = useQueryClient();
  const today = dateInGhana(new Date());
  const maxDate = addDays(today, 90);
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(today);
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VendorClosureDto | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const closures = useQuery({
    queryKey: queryKey(active.id),
    queryFn: async ({ signal }) =>
      (await api.get<VendorClosureDto[]>("vendor/closures", { signal })).data,
  });

  async function createClosure(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (
      startsOn < today ||
      endsOn < startsOn ||
      endsOn > maxDate ||
      endsOn > addDays(startsOn, 89)
    ) {
      setFormError(
        "Choose dates from today up to 90 days ahead, with the end date on or after the start.",
      );
      return;
    }

    setSaving(true);
    try {
      await api.post<VendorClosureDto>("vendor/closures", {
        body: { startsOn, endsOn, reason: reason.trim() || undefined },
      });
      await queryClient.invalidateQueries({ queryKey: queryKey(active.id) });
      setStartsOn(today);
      setEndsOn(today);
      setReason("");
      toast.success("Holiday closure added.");
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function removeClosure() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`vendor/closures/${deleteTarget.id}`);
      await queryClient.invalidateQueries({ queryKey: queryKey(active.id) });
      toast.success("The store is open for those dates again.");
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  if (active.role !== "OWNER") {
    return (
      <Card className="p-5">
        <h1 className="text-[22px] leading-7 font-bold text-navy">Holiday closures</h1>
        <p className="mt-2 text-[15px] leading-[22px] text-ink-muted">
          Only the store owner can manage holiday closures.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <VendorPageHeader
        title="Holiday closures"
        description="Plan days off in advance. Your menu stays visible, but customers can’t place orders during a closure."
      />

      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy">
            <CalendarDays size={21} strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <h2 className="text-[18px] leading-6 font-bold text-navy">Schedule time away</h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Choose whole days, from today through the next 90 days. Closures can’t overlap.
            </p>
          </div>
        </div>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <form onSubmit={createClosure} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label="First day closed">
            {(control) => (
              <Input
                {...control}
                type="date"
                min={today}
                max={startsOn ? [maxDate, addDays(startsOn, 89)].sort()[0] : maxDate}
                required
                value={startsOn}
                onChange={(event) => {
                  setStartsOn(event.target.value);
                  if (endsOn < event.target.value) setEndsOn(event.target.value);
                }}
              />
            )}
          </FormField>
          <FormField label="Last day closed">
            {(control) => (
              <Input
                {...control}
                type="date"
                min={startsOn || today}
                max={maxDate}
                required
                value={endsOn}
                onChange={(event) => setEndsOn(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="Reason"
            hint="Optional"
            help="Customers will see this. Maximum 120 characters."
          >
            {(control) => (
              <Input
                {...control}
                className="sm:col-span-2"
                maxLength={120}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="For example, Christmas break"
              />
            )}
          </FormField>
          <div className="sm:col-span-2">
            <NetworkButton type="submit" loading={saving} loadingLabel="Adding closure…">
              Add closure
            </NetworkButton>
          </div>
        </form>
      </Card>

      <section aria-labelledby="scheduled-closures" className="flex flex-col gap-3">
        <div>
          <h2 id="scheduled-closures" className="text-[18px] leading-6 font-bold text-navy">
            Current and upcoming
          </h2>
          <p className="mt-1 text-[14px] leading-5 text-ink-muted">
            Remove a closure if your plans change.
          </p>
        </div>
        {closures.isPending ? (
          <Card className="h-24 animate-pulse bg-navy-50" aria-busy="true" />
        ) : closures.isError ? (
          <ErrorState
            error={closures.error}
            onRetry={() => void closures.refetch()}
            retrying={closures.isFetching}
          />
        ) : closures.data.length === 0 ? (
          <EmptyState
            title="No closures planned"
            description="Add a holiday or break above whenever you need time away."
          />
        ) : (
          <ul className="grid gap-3">
            {closures.data.map((closure) => (
              <li key={closure.id}>
                <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy">
                      <Clock3 size={19} strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="flex flex-col gap-0.5">
                      <p className="font-semibold text-navy">
                        {showDate(closure.startsOn)}
                        {closure.endsOn !== closure.startsOn
                          ? ` – ${showDate(closure.endsOn)}`
                          : ""}
                      </p>
                      {closure.reason ? (
                        <p className="text-[14px] leading-5 text-ink-muted">{closure.reason}</p>
                      ) : null}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(closure);
                    }}
                  >
                    <Trash2 size={16} strokeWidth={1.75} aria-hidden />
                    Remove
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {deleteError ? <FormAlert>{deleteError}</FormAlert> : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title="Remove this closure?"
        description={
          deleteTarget
            ? `The store will be open for orders again on ${showDate(deleteTarget.startsOn)}${deleteTarget.endsOn !== deleteTarget.startsOn ? ` through ${showDate(deleteTarget.endsOn)}` : ""}.`
            : ""
        }
        confirmLabel="Remove closure"
        destructive
        onConfirm={() => void removeClosure()}
        loading={deleting}
        loadingLabel="Removing…"
      />
    </div>
  );
}
