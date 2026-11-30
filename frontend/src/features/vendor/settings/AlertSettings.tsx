"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { PushPrompt } from "@/features/notifications/PushPrompt";
import { Card } from "@/components/ui/Card";
import { VendorPageHeader } from "@/components/vendor/VendorPageHeader";
import { Switch } from "@/components/ui/Switch";
import { FormAlert } from "@/components/ui/FormAlert";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { errorMessage } from "@/lib/api/errors";
import { useVendor } from "../VendorContext";
import { useSetVendorOrderSms, useVendorNotificationSettings } from "../hooks";
import { playChime, setSoundEnabled, unlockAudio, useSoundEnabled } from "../orders/alerts";

/** Order alerts on this device: phone notifications (push) and the in-page chime. */
export function AlertSettings() {
  const { active } = useVendor();
  const sound = useSoundEnabled();
  const id = useId();
  const smsId = useId();
  const settings = useVendorNotificationSettings(active.id);
  const setSms = useSetVendorOrderSms(active.id);
  const [soundError, setSoundError] = useState<string | null>(null);
  const [smsError, setSmsError] = useState<string | null>(null);

  async function testSound() {
    setSoundError(null);
    const unlocked = await unlockAudio();
    if (!unlocked || !playChime()) {
      setSoundError(
        "Turn off Silent mode and turn up the volume. iPhone does not play app sounds when the ringer switch is on silent.",
      );
    }
  }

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
            onCheckedChange={async (on) => {
              if (on) {
                const unlocked = await unlockAudio();
                if (!unlocked) {
                  setSoundError(
                    "Turn off Silent mode and turn up the volume. iPhone does not play app sounds when the ringer switch is on silent.",
                  );
                }
              }
              setSoundEnabled(on);
              if (on) void testSound();
            }}
          />
        </div>
        {sound ? (
          <Button
            variant="outline"
            className="w-fit"
            onClick={() => void testSound()}
          >
            Play test sound
          </Button>
        ) : null}
        {soundError ? <FormAlert tone="error">{soundError}</FormAlert> : null}
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Browsers only play sound after you have tapped the page once since opening it.
        </p>
        <p className="text-[13px] leading-[18px] text-ink-muted">
          On iPhone, push notifications use the system sound, not this custom sound. The custom sound plays while the app is open.
        </p>
      </Card>
      <Card className="flex flex-col gap-4 p-4 md:p-5">
        <h2 className="text-[18px] leading-6 font-bold text-navy">Order SMS</h2>
        <p className="text-[14px] leading-5 text-ink-muted">
          You always get new orders in the app and as a push notification.
        </p>
        {settings.isPending ? (
          <Skeleton className="h-14 rounded-lg" />
        ) : settings.isError ? (
          <ErrorState error={settings.error} onRetry={() => void settings.refetch()} retrying={settings.isFetching} />
        ) : (
          <>
            {settings.data.blockedByChooLink ? (
              <FormAlert tone="info">
                ChooLink has turned off order SMS for your store
                {settings.data.blockedReason ? `: ${settings.data.blockedReason}` : "."}
              </FormAlert>
            ) : settings.data.platformOff ? (
              <FormAlert tone="info">Order SMS is currently off for all stores.</FormAlert>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={smsId} className="flex flex-col gap-1">
                <span className="text-[15px] leading-5 font-semibold text-navy">SMS for every new order</span>
                <span className="text-[13px] leading-[18px] text-ink-muted">
                  Text alerts are an extra backup when SMS is available.
                </span>
              </label>
              <Switch
                id={smsId}
                checked={settings.data.enabled}
                disabled={settings.data.blockedByChooLink || setSms.isPending}
                onCheckedChange={async (enabled) => {
                  setSmsError(null);
                  try {
                    await setSms.mutateAsync(enabled);
                  } catch (error) {
                    setSmsError(errorMessage(error));
                  }
                }}
              />
            </div>
            {smsError ? <FormAlert tone="error">{smsError}</FormAlert> : null}
          </>
        )}
      </Card>
    </div>
  );
}
