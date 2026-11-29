"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/lib/api/errors";
import { applyApiErrors } from "@/lib/api/forms";
import type { AddressDto } from "@/lib/api/types/account";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { BackLink } from "./BackLink";
import { MAX_ADDRESSES, useAddresses, useDeleteAddress, useSaveAddress } from "./hooks";

// mirrors readAddress() in account.controller.ts
const addressSchema = z.object({
  label: z.string().trim().min(1, "Give it a name, such as Home").max(40),
  area: z.string().trim().min(1, "Enter the area").max(100),
  town: z.string().trim().max(80),
  landmark: z.string().trim().max(150),
  directions: z.string().trim().max(500),
  recipientPhone: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (!value) return;
      const parsed = parseGhanaPhone(value);
      if (!parsed.ok)
        ctx.addIssue({ code: "custom", message: phoneProblemMessage(parsed.problem) });
    }),
  isDefault: z.boolean(),
});
type AddressForm = z.infer<typeof addressSchema>;
const FIELDS = ["label", "area", "town", "landmark", "directions", "recipientPhone"] as const;

function AddressSheet({
  address,
  open,
  onOpenChange,
  first,
}: {
  address: AddressDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  first: boolean;
}) {
  const save = useSaveAddress();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors },
  } = useForm<AddressForm>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      label: address?.label ?? "",
      area: address?.area ?? "",
      town: address?.town ?? "",
      landmark: address?.landmark ?? "",
      directions: address?.directions ?? "",
      recipientPhone: address?.recipientPhone ? formatPhone(address.recipientPhone) : "",
      isDefault: address?.isDefault ?? first,
    },
  });
  const isDefault = useWatch({ control, name: "isDefault" });

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    const phone = parseGhanaPhone(v.recipientPhone);
    try {
      await save.mutateAsync({
        id: address?.id,
        input: {
          label: v.label,
          area: v.area,
          town: v.town || null,
          landmark: v.landmark || null,
          directions: v.directions || null,
          recipientPhone: phone.ok ? phone.e164 : null,
          isDefault: v.isDefault,
        },
      });
      toast.success(address ? "Address updated." : "Address saved.");
      onOpenChange(false);
    } catch (error) {
      if (!applyApiErrors(error, setError, FIELDS)) setFormError(errorMessage(error));
    }
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={address ? "Edit address" : "New address"}
      footer={
        <NetworkButton
          size="lg"
          fullWidth
          onClick={() => void onSubmit()}
          loading={save.isPending}
          loadingLabel="Saving…"
        >
          Save address
        </NetworkButton>
      }
    >
      <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3 py-1">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Name" error={errors.label?.message}>
          {(control) => (
            <Input {...control} placeholder="Home, Office, Hostel…" {...register("label")} />
          )}
        </FormField>
        <FormField label="Area" error={errors.area?.message} required>
          {(control) => <Input {...control} {...register("area")} />}
        </FormField>
        <FormField label="Town" hint="(optional)" error={errors.town?.message}>
          {(control) => <Input {...control} {...register("town")} />}
        </FormField>
        <FormField label="Landmark" hint="(optional)" error={errors.landmark?.message}>
          {(control) => <Input {...control} {...register("landmark")} />}
        </FormField>
        <FormField
          label="Directions for the delivery guy"
          hint="(optional)"
          error={errors.directions?.message}
        >
          {(control) => <Textarea {...control} rows={2} {...register("directions")} />}
        </FormField>
        <FormField
          label="Phone for this address"
          hint="(optional)"
          help="Leave empty to use your account number."
          error={errors.recipientPhone?.message}
        >
          {(control) => <PhoneInput {...control} {...register("recipientPhone")} />}
        </FormField>
        <Checkbox
          checked={isDefault}
          onCheckedChange={(checked) => setValue("isDefault", checked, { shouldDirty: true })}
        >
          Use as my default address
        </Checkbox>
      </form>
    </Sheet>
  );
}

export function AddressesView() {
  const addresses = useAddresses();
  const remove = useDeleteAddress();
  const [editing, setEditing] = useState<AddressDto | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [deleting, setDeleting] = useState<AddressDto | null>(null);
  const list = addresses.data ?? [];
  const full = list.length >= MAX_ADDRESSES;

  const openNew = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <BackLink />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
          Delivery addresses
        </h1>
        {list.length > 0 ? (
          <Button variant="outline" onClick={openNew} disabled={full}>
            <Plus size={18} strokeWidth={1.75} aria-hidden />
            Add address
          </Button>
        ) : null}
      </div>
      {full ? (
        <FormAlert tone="info">
          You can save up to {MAX_ADDRESSES} addresses. Remove one to add another.
        </FormAlert>
      ) : null}

      {addresses.isPending ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : addresses.isError ? (
        <ErrorState error={addresses.error} onRetry={() => void addresses.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title="No saved addresses"
          description="Save where you usually eat so checkout is quicker."
          action={<Button onClick={openNew}>Add an address</Button>}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((a) => (
            <li key={a.id}>
              <Card className="flex items-start gap-3 p-4">
                <MapPin
                  size={20}
                  strokeWidth={1.75}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-navy"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-navy">
                    {a.label}
                    {a.isDefault ? <Badge tone="gold">Default</Badge> : null}
                  </p>
                  <p className="text-[15px] text-ink">
                    {[a.area, a.town].filter(Boolean).join(", ")}
                  </p>
                  {a.landmark ? (
                    <p className="text-[13px] leading-[18px] text-ink-muted">{a.landmark}</p>
                  ) : null}
                  {a.recipientPhone ? (
                    <p className="text-[13px] leading-[18px] text-ink-muted">
                      {formatPhone(a.recipientPhone)}
                    </p>
                  ) : null}
                </div>
                <IconButton
                  label={`Edit ${a.label}`}
                  onClick={() => {
                    setEditing(a);
                    setSheetOpen(true);
                  }}
                >
                  <Pencil size={18} strokeWidth={1.75} aria-hidden />
                </IconButton>
                <IconButton label={`Remove ${a.label}`} onClick={() => setDeleting(a)}>
                  <Trash2 size={18} strokeWidth={1.75} aria-hidden className="text-danger" />
                </IconButton>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {sheetOpen ? (
        <AddressSheet
          key={editing?.id ?? "new"}
          address={editing}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          first={list.length === 0}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Remove ${deleting?.label ?? "this address"}?`}
        description="Orders already placed keep their delivery details."
        confirmLabel="Remove"
        destructive
        loading={remove.isPending}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })
        }
      />
    </div>
  );
}
