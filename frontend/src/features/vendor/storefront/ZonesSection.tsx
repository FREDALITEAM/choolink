"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { MapPin, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { DeliveryZoneDto } from "@/lib/api/types/marketplace";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { formatGhs, toMoneyString } from "@/lib/format/money";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useVendor } from "../VendorContext";
import { useSaveZone } from "../hooks";

const amount = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => toMoneyString(v || "0") !== null, `Enter the ${label} like 10 or 10.50.`);

const schema = z.object({
  name: z.string().trim().min(2, "Name the zone (at least 2 characters).").max(80),
  description: z.string().max(300),
  feeGhs: amount("delivery fee").refine(
    (v) => v.length > 0,
    "Enter the delivery fee (0 for free).",
  ),
  minOrderGhs: amount("minimum order"),
});
type Form = z.infer<typeof schema>;
const FIELDS = ["name", "description", "feeGhs", "minOrderGhs"] as const;

function ZoneDialog({
  zone,
  open,
  onOpenChange,
}: {
  zone: DeliveryZoneDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { active } = useVendor();
  const save = useSaveZone(active.id);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: zone?.name ?? "",
      description: zone?.description ?? "",
      feeGhs: zone?.feeGhs ?? "",
      minOrderGhs: zone && zone.minOrderGhs !== "0.00" ? zone.minOrderGhs : "",
    },
  });

  async function onSubmit(values: Form) {
    setFormError(null);
    try {
      await save.mutateAsync({
        id: zone?.id,
        name: values.name.trim(),
        description: values.description.trim() || null,
        feeGhs: toMoneyString(values.feeGhs) ?? values.feeGhs,
        minOrderGhs: toMoneyString(values.minOrderGhs || "0") ?? "0.00",
      });
      toast.success(zone ? "Zone saved." : "Zone added.");
      onOpenChange(false);
    } catch (error) {
      if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!isSubmitting}
      title={zone ? `Edit ${zone.name}` : "Add a delivery zone"}
      description="An area you deliver to, with its fee. Customers choose a zone at checkout."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <NetworkButton
            type="submit"
            form="zone-form"
            loading={isSubmitting}
            loadingLabel="Saving…"
          >
            {zone ? "Save zone" : "Add zone"}
          </NetworkButton>
        </>
      }
    >
      <form
        id="zone-form"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Zone name" error={errors.name?.message} required>
          {(c) => (
            <Input {...c} maxLength={80} placeholder="Campus, New Town…" {...register("name")} />
          )}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Delivery fee" error={errors.feeGhs?.message} required>
            {(c) => <MoneyInput {...c} {...register("feeGhs")} />}
          </FormField>
          <FormField label="Minimum order" hint="(optional)" error={errors.minOrderGhs?.message}>
            {(c) => <MoneyInput {...c} {...register("minOrderGhs")} />}
          </FormField>
        </div>
        <FormField label="Description" hint="(optional)" error={errors.description?.message}>
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              maxLength={300}
              placeholder="Which streets or halls this covers"
              {...register("description")}
            />
          )}
        </FormField>
      </form>
    </Dialog>
  );
}

function ZoneCard({
  zone,
  readOnly,
  onEdit,
}: {
  zone: DeliveryZoneDto;
  readOnly: boolean;
  onEdit: () => void;
}) {
  const { active } = useVendor();
  const save = useSaveZone(active.id);
  const free = zone.feeGhs === "0.00";
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-4 transition-colors",
        zone.isActive ? "border-line bg-white shadow-card" : "border-dashed border-line bg-canvas",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg",
            zone.isActive ? "bg-navy-50 text-navy" : "bg-white text-ink-muted",
          )}
        >
          <MapPin size={20} strokeWidth={1.75} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-bold text-navy">{zone.name}</span>
          <span className="text-[13px] leading-[18px] text-ink-muted">
            {zone.isActive ? "Customers can choose this zone" : "Switched off"}
          </span>
        </div>
        <Switch
          checked={zone.isActive}
          disabled={readOnly || save.isPending}
          aria-label={`Deliver to ${zone.name}`}
          onCheckedChange={(isActive) =>
            void save
              .mutateAsync({
                id: zone.id,
                name: zone.name,
                description: zone.description,
                feeGhs: zone.feeGhs,
                minOrderGhs: zone.minOrderGhs,
                isActive,
              })
              .then(() =>
                toast.success(
                  isActive ? `${zone.name} switched on.` : `${zone.name} switched off.`,
                ),
              )
              .catch((error) => toast.error(error))
          }
        />
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-navy-50/70 px-3 py-2">
          <dt className="text-[12px] font-semibold text-ink-muted">Delivery fee</dt>
          <dd className="text-[16px] font-bold text-navy tabular-nums">
            {free ? "Free" : formatGhs(zone.feeGhs)}
          </dd>
        </div>
        <div className="rounded-lg bg-navy-50/70 px-3 py-2">
          <dt className="text-[12px] font-semibold text-ink-muted">Minimum order</dt>
          <dd className="text-[16px] font-bold text-navy tabular-nums">
            {zone.minOrderGhs === "0.00" ? "None" : formatGhs(zone.minOrderGhs)}
          </dd>
        </div>
      </dl>
      {zone.description ? (
        <p className="line-clamp-2 text-[13px] leading-[18px] text-ink-muted">{zone.description}</p>
      ) : null}
      {readOnly ? null : (
        <Button variant="outline" size="sm" className="w-fit" onClick={onEdit}>
          <Pencil size={16} strokeWidth={1.75} aria-hidden />
          Edit zone
        </Button>
      )}
    </li>
  );
}

export function ZonesSection({
  vendor,
  readOnly,
}: {
  vendor: PrivateVendorDto;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState<DeliveryZoneDto | "new" | null>(null);
  const zones = [...vendor.deliveryZones].sort(
    (a, b) => Number(b.isActive) - Number(a.isActive) || a.sortOrder - b.sortOrder,
  );

  return (
    <div className="flex flex-col gap-3">
      {!vendor.deliveryEnabled ? (
        <FormAlert tone="info">
          Delivery is off. Turn it on under Service to use these zones.
        </FormAlert>
      ) : null}
      {zones.length === 0 && readOnly ? (
        <EmptyState
          title="No delivery zones"
          description="Add the areas you deliver to and what each costs."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {zones.map((zone) => (
            <ZoneCard
              key={zone.id}
              zone={zone}
              readOnly={readOnly}
              onEdit={() => setEditing(zone)}
            />
          ))}
          {readOnly ? null : (
            <li>
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="flex size-full min-h-40 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-surface p-4 text-center transition-colors hover:border-navy/50 hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                <span className="grid size-10 place-items-center rounded-full bg-gold text-brand-navy-deep">
                  <Plus size={20} strokeWidth={2.25} aria-hidden />
                </span>
                <span className="text-[15px] font-bold text-navy">Add a delivery zone</span>
                <span className="text-[13px] leading-[18px] text-ink-muted">
                  {zones.length === 0
                    ? "Add the areas you deliver to and what each costs."
                    : "Another area, with its own fee."}
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {editing ? (
        <ZoneDialog
          key={editing === "new" ? "new" : editing.id}
          zone={editing === "new" ? null : editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      ) : null}
    </div>
  );
}
