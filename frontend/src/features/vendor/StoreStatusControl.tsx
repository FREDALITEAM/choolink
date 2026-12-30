"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { Popover } from "@/components/ui/Popover";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Switch } from "@/components/ui/Switch";
import type { ManualStatus, PrivateVendorDto } from "@/lib/api/types/vendor";
import { useNowMinute } from "@/lib/hooks/useNowMinute";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useMyVendor, useSetAvailability } from "./hooks";
import { storeLabel } from "./storeLabel";
import { useVendor } from "./VendorContext";

const MODES = [
  { value: "AUTO", label: "Follow my opening hours", description: "Opens and closes by itself." },
  { value: "OPEN", label: "Open now", description: "Open whatever the hours say." },
  { value: "CLOSED", label: "Closed", description: "Customers can't order until you open." },
] as const;

const DOT = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  neutral: "bg-ink-muted",
};

/** Opening mode and the "accepting orders" pause → PATCH /vendor/availability. Anyone in the workspace may use it. */
export function AvailabilityControls({ vendor }: { vendor: PrivateVendorDto }) {
  const { active } = useVendor();
  const { mutateAsync, isPending } = useSetAvailability(active.id);
  const switchId = useId();

  if (vendor.status === "REJECTED") {
    return (
      <p className="text-[13px] leading-[18px] text-ink-muted">
        This application was declined, so the store can&apos;t open.
      </p>
    );
  }

  async function change(input: { manualStatus?: ManualStatus; acceptingOrders?: boolean }) {
    try {
      const next = await mutateAsync(input);
      toast.success(`Your store: ${storeLabel(next, Date.now()).text}.`);
    } catch (error) {
      toast.error(error);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <RadioCardGroup
        label="Opening mode"
        options={MODES}
        value={vendor.manualStatus}
        onValueChange={(value) => void change({ manualStatus: value as ManualStatus })}
      />
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={switchId} className="flex flex-col">
          <span className="text-[15px] leading-5 font-semibold text-navy">
            Accepting new orders
          </span>
          <span className="text-[13px] leading-[18px] text-ink-muted">
            {vendor.debtHold
              ? "Unavailable while the store is paused for an outstanding balance."
              : "Turn off to pause during a rush."}
          </span>
        </label>
        <Switch
          id={switchId}
          checked={vendor.acceptingOrders}
          disabled={isPending || Boolean(vendor.debtHold)}
          onCheckedChange={(checked) => void change({ acceptingOrders: checked })}
        />
      </div>
      {vendor.status !== "VERIFIED" ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Customers can order once ChooLink has approved your store
          {vendor.payout.ready ? "" : " and your payout account is active"}.
        </p>
      ) : !vendor.payout.ready ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Customers can order once your payout account is active.
        </p>
      ) : null}
    </div>
  );
}

/** Header control showing the store's state as the API reports it, opening the availability controls. */
export function StoreStatusControl() {
  const { active } = useVendor();
  const { data: vendor } = useMyVendor(active.id, 60_000);
  const now = useNowMinute();

  if (!vendor) return null;
  const label = storeLabel(vendor, now);

  return (
    <Popover
      label="Store status"
      align="start"
      className="flex w-80 flex-col gap-4"
      trigger={
        <button
          type="button"
          className="flex h-11 max-w-60 min-w-0 items-center gap-2 rounded-full border border-line bg-surface px-3 text-[13px] leading-[18px] font-semibold text-navy hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", DOT[label.tone])} />
          <span className="truncate">
            <span className="sr-only">Store status: </span>
            {label.text}
          </span>
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
        </button>
      }
    >
      <p className="text-[15px] leading-5 font-bold text-navy">{label.text}</p>
      <AvailabilityControls vendor={vendor} />
    </Popover>
  );
}
