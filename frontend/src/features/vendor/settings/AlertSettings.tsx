"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { PushPrompt } from "@/features/notifications/PushPrompt";
import { Card } from "@/components/ui/Card";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { Switch } from "@/components/ui/Switch";
import { playChime, setSoundEnabled, unlockAudio, useSoundEnabled } from "../orders/alerts";

/** Order alerts on this device: phone notifications (push) and the in-page chime. */
export function AlertSettings() {
  const sound = useSoundEnabled();
  const id = useId();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <VendorPageHeader
        title="Order alerts"
        description="Choose how this device lets you know when a new order arrives."
      />
      <PushPrompt where="vendor" />
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <p className="text-[15px] leading-[22px] text-ink">
          While a workspace page is open, new orders always show a message and a number in the
          browser tab, like &ldquo;(2) ChooLink&rdquo;.
        </p>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={id} className="flex flex-col">
            <span className="text-[15px] leading-5 font-semibold text-navy">
              Play a sound for new orders
            </span>
            <span className="text-[13px] leading-[18px] text-ink-muted">
              Saved on this device only. Your phone&apos;s volume and silent mode still apply.
            </span>
          </label>
          <Switch
            id={id}
            checked={sound}
            onCheckedChange={(on) => {
              if (on) unlockAudio();
              setSoundEnabled(on);
              if (on) setTimeout(playChime, 50);
            }}
          />
        </div>
        {sound ? (
          <Button
            variant="outline"
            className="w-fit"
            onClick={() => {
              unlockAudio();
              setTimeout(playChime, 50);
            }}
          >
            Play test sound
          </Button>
        ) : null}
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Browsers only play sound after you have tapped the page once since opening it.
        </p>
      </Card>
    </div>
  );
}
