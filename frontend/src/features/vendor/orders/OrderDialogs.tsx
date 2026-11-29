"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { ShareLinkCard } from "@/components/shared/ShareLinkCard";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { OtpInput } from "@/components/ui/OtpInput";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Sheet } from "@/components/ui/Sheet";
import { Textarea } from "@/components/ui/Textarea";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { VendorOrderDto } from "@/lib/api/types/vendor";
import { useSetting } from "@/lib/config/ConfigProvider";
import { formatPhone, parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useDispatch, useOrderAction } from "../hooks";

type Open = { open: boolean; onOpenChange: (open: boolean) => void };

/** Reject, cancel and "couldn't deliver": a quick reason with one tap, or the vendor's own words. */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  reasons,
  confirmLabel,
  pendingLabel,
  destructive,
  onConfirm,
}: Open & {
  title: string;
  description: string;
  reasons: readonly string[];
  confirmLabel: string;
  pendingLabel: string;
  destructive?: boolean;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function confirm() {
    const reason = text.trim();
    if (reason.length < 3) {
      setError("Choose a reason or write one (at least 3 characters).");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason);
      setText("");
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!pending}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Go back
          </Button>
          <NetworkButton
            variant={destructive ? "danger" : "secondary"}
            onClick={() => void confirm()}
            loading={pending}
            loadingLabel={pendingLabel}
          >
            {confirmLabel}
          </NetworkButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div role="group" aria-label="Common reasons" className="flex flex-wrap gap-2">
          {reasons.map((reason) => (
            <button
              key={reason}
              type="button"
              aria-pressed={text === reason}
              onClick={() => {
                setText(reason);
                setError(null);
              }}
              className={cn(
                "min-h-11 rounded-full border px-4 text-left text-[15px] leading-5 font-semibold focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
                text === reason
                  ? "border-navy bg-navy text-white"
                  : "border-line bg-white text-navy hover:bg-navy-50",
              )}
            >
              {reason}
            </button>
          ))}
        </div>
        <FormField label="Reason" error={error ?? undefined} required>
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              maxLength={300}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </FormField>
      </div>
    </Dialog>
  );
}

/** The customer asked to cancel after acceptance: the vendor agrees (refund) or explains why not. */
export function CancellationDecisionDialog({
  order,
  vendorId,
  open,
  onOpenChange,
}: Open & { order: VendorOrderDto; vendorId: string }) {
  const { mutateAsync } = useOrderAction(vendorId, order.id);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setPending(approve ? "approve" : "decline");
    setError(null);
    try {
      await mutateAsync({ type: "cancellation", approve, note: note.trim() || undefined });
      toast.success(
        approve
          ? "Order cancelled. ChooLink will return the payment to the customer's original account by the promised date."
          : "Cancellation declined. The customer has been told.",
      );
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!pending}
      title="The customer wants to cancel"
      description={
        order.cancellationRequest?.reason
          ? `Their reason: "${order.cancellationRequest.reason}". If you agree, ChooLink returns the payment to their original account by the promised date.`
          : "If you agree, ChooLink returns the payment to the customer's original account by the promised date. Decline if you've already cooked."
      }
      footer={
        <>
          <NetworkButton
            variant="outline"
            onClick={() => void decide(false)}
            disabled={pending !== null}
            loading={pending === "decline"}
            loadingLabel="Declining…"
          >
            Decline, keep the order
          </NetworkButton>
          <NetworkButton
            variant="danger"
            onClick={() => void decide(true)}
            disabled={pending !== null}
            loading={pending === "approve"}
            loadingLabel="Cancelling…"
          >
            Agree and cancel
          </NetworkButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? <FormAlert>{error}</FormAlert> : null}
        <FormField label="Note to the customer" hint="(optional)">
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              maxLength={300}
              placeholder="We've already started cooking."
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </FormField>
      </div>
    </Dialog>
  );
}

/**
 * The delivery guy's name and phone (both required). The API texts him the buyer's details and his delivery link, and
 * texts the buyer his name and number; the link card that follows is only a backup way to share it.
 */
export function DispatchSheet({
  order,
  vendorId,
  open,
  onOpenChange,
  onLink,
}: Open & { order: VendorOrderDto; vendorId: string; onLink: (url: string) => void }) {
  const { mutateAsync, isPending } = useDispatch(vendorId, order.id);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const trimmed = name.trim();
    setNameError(trimmed.length >= 2 ? null : "Enter the delivery guy's name.");
    const parsed = parseGhanaPhone(phone);
    setPhoneError(parsed.ok ? null : phoneProblemMessage(parsed.problem));
    if (trimmed.length < 2 || !parsed.ok) return;
    setError(null);
    try {
      const result = await mutateAsync({ deliveryGuyName: trimmed, deliveryGuyPhone: parsed.e164 });
      onLink(result.deliveryLink);
      toast.success(
        "Out for delivery. The buyer and the delivery guy have each other's numbers by SMS.",
      );
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !isPending && onOpenChange(next)}
      title="Send out for delivery"
      description="We text the delivery guy the buyer's name, phone and directions with a link to mark it delivered, and text the buyer his name and number."
      footer={
        <NetworkButton
          size="lg"
          fullWidth
          onClick={() => void send()}
          loading={isPending}
          loadingLabel="Sending…"
        >
          Send out for delivery
        </NetworkButton>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {error ? <FormAlert>{error}</FormAlert> : null}
        <FormField label="Delivery guy's name" required error={nameError ?? undefined}>
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Delivery guy's phone" required error={phoneError ?? undefined}>
          {(control) => (
            <PhoneInput
              {...control}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          )}
        </FormField>
      </div>
    </Sheet>
  );
}

/** Backup only: the API already texted this link to the delivery guy. */
export function DeliveryLinkCard({ order, url }: { order: VendorOrderDto; url: string }) {
  return (
    <ShareLinkCard
      title="Delivery link (already sent by SMS)"
      url={url}
      message={`ChooLink delivery ${order.code}${order.delivery?.area ? ` to ${order.delivery.area}` : ""}. Open for the buyer's number and directions, then tap Delivered:`}
    />
  );
}

/** Delivery orders have no code: the vendor marks them delivered (for example when the delivery guy phones in). */
export function DeliveredDialog({
  order,
  vendorId,
  open,
  onOpenChange,
}: Open & { order: VendorOrderDto; vendorId: string }) {
  const { mutateAsync, isPending } = useOrderAction(vendorId, order.id);
  const [error, setError] = useState<string | null>(null);
  const guy = order.delivery?.deliveryGuyName;

  async function confirm() {
    setError(null);
    try {
      await mutateAsync({ type: "delivered" });
      toast.success("Marked as delivered. Order complete.");
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!isPending}
      title="Mark as delivered?"
      description={`Only once the buyer has the food${guy ? ` (for example when ${guy} calls to confirm)` : ""}. This completes order ${order.code}.`}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Not yet
          </Button>
          <NetworkButton onClick={() => void confirm()} loading={isPending} loadingLabel="Saving…">
            Mark delivered
          </NetworkButton>
        </>
      }
    >
      {error ? <FormAlert>{error}</FormAlert> : null}
    </Dialog>
  );
}

/**
 * Pickup only: the customer's 2-digit collection code completes the order. Wrong codes count; after a few
 * (orders.handover_max_attempts), ChooLink support must step in.
 */
export function CompleteDialog({
  order,
  vendorId,
  open,
  onOpenChange,
}: Open & { order: VendorOrderDto; vendorId: string }) {
  const { mutateAsync, isPending } = useOrderAction(vendorId, order.id);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(order.handoverLocked);
  const supportPhone = useSetting<string | null>("support.contact_phone", null);
  const supportEmail = useSetting<string | null>("support.contact_email", null);
  const isLocked = locked || order.handoverLocked;

  async function submit(value: string) {
    if (!/^\d{2}$/.test(value)) {
      setError("Enter both digits.");
      return;
    }
    setError(null);
    try {
      await mutateAsync({ type: "complete", code: value });
      toast.success("Collected. Order complete.");
      setCode("");
      onOpenChange(false);
    } catch (err) {
      setCode("");
      if (err instanceof ApiError && err.key === "handover_locked") setLocked(true);
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!isPending}
      title={isLocked ? "Collection locked" : "Enter the collection code"}
      description={
        isLocked
          ? undefined
          : "Ask the customer for the 2-digit collection code on their order page. Hand over the food once it's accepted."
      }
      footer={
        isLocked ? (
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        ) : (
          <NetworkButton
            onClick={() => void submit(code)}
            loading={isPending}
            loadingLabel="Checking…"
            disabled={code.length !== 2}
          >
            Confirm collection
          </NetworkButton>
        )
      }
    >
      {isLocked ? (
        <div className="flex flex-col gap-3">
          <FormAlert>
            Too many wrong codes. Contact ChooLink support to confirm this collection.
          </FormAlert>
          <div className="flex items-start gap-3 text-[15px] leading-[22px]">
            <Lock
              size={20}
              strokeWidth={1.75}
              aria-hidden
              className="mt-0.5 shrink-0 text-danger"
            />
            <p>
              Keep the food until support confirms.
              {supportPhone ? (
                <>
                  {" "}
                  Call{" "}
                  <a className="font-semibold text-navy underline" href={`tel:${supportPhone}`}>
                    {formatPhone(supportPhone)}
                  </a>
                </>
              ) : null}
              {supportEmail ? (
                <>
                  {supportPhone ? " or email " : " Email "}
                  <a className="font-semibold text-navy underline" href={`mailto:${supportEmail}`}>
                    {supportEmail}
                  </a>
                </>
              ) : null}
              {supportPhone || supportEmail ? "." : null} Give them order {order.code}.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <OtpInput
            length={2}
            label="Collection code"
            value={code}
            onChange={(value) => {
              setCode(value);
              setError(null);
            }}
            onComplete={(value) => void submit(value)}
            disabled={isPending}
            invalid={Boolean(error)}
          />
          {error ? (
            <p role="alert" className="text-[15px] leading-[22px] font-semibold text-danger">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
