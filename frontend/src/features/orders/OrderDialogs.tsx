"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Sheet } from "@/components/ui/Sheet";
import { Textarea } from "@/components/ui/Textarea";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { OrderDto } from "@/lib/api/types/order";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { useCancelOrder, useUpdateDelivery } from "./hooks";

type CancelProps = { order: OrderDto; open: boolean; onOpenChange: (open: boolean) => void };

/** Before acceptance the order is cancelled (and refunded if paid); after it, the customer can only ask and the vendor decides. */
export function CancelOrderDialog({ order, open, onOpenChange }: CancelProps) {
  const cancel = useCancelOrder(order.id);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const request = order.status === "ACCEPTED" || order.status === "PREPARING";
  const paid = order.paymentStatus === "PAID";

  async function confirm() {
    const text = reason.trim();
    if (text && text.length < 3) {
      setError("Write at least 3 characters, or leave it empty.");
      return;
    }
    try {
      await cancel.mutateAsync(text || null);
      setReason("");
      setError(null);
      onOpenChange(false);
    } catch {
      // The hook shows the message; the dialog stays open so the person can try again.
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!cancel.isPending}
      title={request ? "Ask the vendor to cancel?" : "Cancel this order?"}
      description={
        request
          ? `${order.vendor.name} may already be cooking, so they decide. If they agree, you are refunded in full.`
          : paid
            ? "The vendor has not accepted yet. You will be refunded in full to the way you paid."
            : "Nothing has been paid, so nothing is charged."
      }
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={cancel.isPending}>
            Keep my order
          </Button>
          <NetworkButton
            variant="danger"
            onClick={confirm}
            loading={cancel.isPending}
            loadingLabel={request ? "Sending…" : "Cancelling…"}
          >
            {request ? "Send request" : "Cancel order"}
          </NetworkButton>
        </>
      }
    >
      <FormField label="Reason" hint="(optional)" error={error ?? undefined}>
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ordered by mistake"
          />
        )}
      </FormField>
    </Dialog>
  );
}

type DeliveryProps = { order: OrderDto; open: boolean; onOpenChange: (open: boolean) => void };

export function EditDeliverySheet({ order, open, onOpenChange }: DeliveryProps) {
  const update = useUpdateDelivery(order.id);
  const d = order.delivery;
  const [fields, setFields] = useState({
    area: d?.area ?? "",
    town: d?.town ?? "",
    landmark: d?.landmark ?? "",
    directions: d?.directions ?? "",
    phone: formatPhone(order.recipientPhone),
  });
  const [errors, setErrors] = useState<{ area?: string; phone?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function save() {
    const next: typeof errors = {};
    if (!fields.area.trim()) next.area = "Enter the area to deliver to.";
    const phone = parseGhanaPhone(fields.phone);
    if (fields.phone.trim() && !phone.ok) next.phone = phoneProblemMessage(phone.problem);
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;
    try {
      await update.mutateAsync({
        area: fields.area.trim(),
        town: fields.town.trim() || null,
        landmark: fields.landmark.trim() || null,
        directions: fields.directions.trim() || null,
        recipientPhone: phone.ok ? phone.e164 : null,
      });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        const area = error.details.find((x) => x.field === "area")?.message;
        if (area) setErrors({ area });
      }
      setFormError(errorMessage(error));
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Change delivery details"
      description={`The delivery area stays ${d?.zone ?? "the same"}; the fee does not change.`}
      footer={
        <NetworkButton
          size="lg"
          fullWidth
          onClick={save}
          loading={update.isPending}
          loadingLabel="Saving…"
        >
          Save changes
        </NetworkButton>
      }
    >
      <div className="flex flex-col gap-3 py-1">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <FormField label="Area" error={errors.area} required>
          {(control) => (
            <Input
              {...control}
              value={fields.area}
              maxLength={100}
              onChange={(e) => setFields((f) => ({ ...f, area: e.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Town" hint="(optional)">
          {(control) => (
            <Input
              {...control}
              value={fields.town}
              maxLength={80}
              onChange={(e) => setFields((f) => ({ ...f, town: e.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Landmark" hint="(optional)">
          {(control) => (
            <Input
              {...control}
              value={fields.landmark}
              maxLength={150}
              onChange={(e) => setFields((f) => ({ ...f, landmark: e.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Directions for the delivery guy" hint="(optional)">
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              maxLength={500}
              value={fields.directions}
              onChange={(e) => setFields((f) => ({ ...f, directions: e.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Phone for the delivery guy" error={errors.phone}>
          {(control) => (
            <PhoneInput
              {...control}
              value={fields.phone}
              onChange={(e) => setFields((f) => ({ ...f, phone: e.target.value }))}
            />
          )}
        </FormField>
      </div>
    </Sheet>
  );
}
