"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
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

function ZoneRow({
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
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-semibold text-navy">{zone.name}</span>
        <span className="text-[13px] leading-[18px] text-ink-muted">
          Fee {formatGhs(zone.feeGhs)}
          {zone.minOrderGhs !== "0.00" ? ` · minimum ${formatGhs(zone.minOrderGhs)}` : ""}
          {zone.isActive ? "" : " · switched off"}
        </span>
      </div>
      {readOnly ? null : (
        <IconButton label={`Edit ${zone.name}`} onClick={onEdit}>
          <Pencil size={18} strokeWidth={1.75} />
        </IconButton>
      )}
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
              toast.success(isActive ? `${zone.name} switched on.` : `${zone.name} switched off.`),
            )
            .catch((error) => toast.error(error))
        }
      />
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
  const zones = [...vendor.deliveryZones].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="flex flex-col gap-3">
      {!vendor.deliveryEnabled ? (
        <FormAlert tone="info">
          Delivery is off. Turn it on under Service to use these zones.
        </FormAlert>
      ) : null}
      {zones.length === 0 ? (
        <EmptyState
          title="No delivery zones"
          description="Add the areas you deliver to and what each costs."
        />
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {zones.map((zone) => (
            <ZoneRow
              key={zone.id}
              zone={zone}
              readOnly={readOnly}
              onEdit={() => setEditing(zone)}
            />
          ))}
        </ul>
      )}
      {readOnly ? null : (
        <Button variant="outline" className="w-fit" onClick={() => setEditing("new")}>
          <Plus size={18} strokeWidth={2} aria-hidden />
          Add zone
        </Button>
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
