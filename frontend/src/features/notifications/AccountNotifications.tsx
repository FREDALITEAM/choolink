"use client";

import { useState } from "react";
import { Smartphone, Trash2 } from "lucide-react";
import { BackLink } from "@/features/account/BackLink";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format/dates";
import { disablePush } from "@/lib/pwa/push";
import { toast } from "@/lib/toast";
import { PushPrompt } from "./PushPrompt";
import { useLocalPush, usePushConfig, usePushDevices, useRefreshPush } from "./push";

function ThisDevice() {
  const config = usePushConfig();
  const local = useLocalPush();
  const refresh = useRefreshPush();
  const [pending, setPending] = useState<"off" | "test" | null>(null);

  if (local.isPending) return <Skeleton className="h-24 rounded-xl" />;
  if (!local.data?.supported) {
    return (
      <FormAlert tone="info">
        This browser can&apos;t receive notifications. On an iPhone, add ChooLink to your Home
        Screen first (Share → Add to Home Screen), then open it from there. You still get updates in
        the app and by SMS.
      </FormAlert>
    );
  }
  if (config.data && (!config.data.enabled || !config.data.publicKey)) {
    return (
      <FormAlert tone="info">
        Phone notifications aren&apos;t available right now. You still get updates here in the app
        and by SMS.
      </FormAlert>
    );
  }
  if (!local.data.subscribed || local.data.permission !== "granted")
    return <PushPrompt where="account" />;

  async function test() {
    setPending("test");
    try {
      const res = await api.post<{ queued: number; pushDeliverable: boolean }>("push/test");
      toast.success(
        res.data.queued > 0
          ? "Test notification sent. It should arrive in a few seconds."
          : "No device is ready to receive it.",
      );
    } catch (error) {
      toast.error(error);
    } finally {
      setPending(null);
    }
  }

  async function off() {
    setPending("off");
    try {
      await disablePush();
      toast.success("Notifications are off for this device.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(null);
      refresh();
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <p className="text-[15px] leading-5 font-bold text-navy">
        Notifications are on for this device
      </p>
      <p className="text-[13px] leading-[18px] text-ink-muted">
        Order updates, Pay for Me payments and thank-yous arrive even when ChooLink is closed.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          loading={pending === "test"}
          loadingLabel="Sending…"
          disabled={pending !== null}
          onClick={() => void test()}
        >
          Send a test notification
        </Button>
        <Button
          size="sm"
          variant="outline"
          loading={pending === "off"}
          loadingLabel="Turning off…"
          disabled={pending !== null}
          onClick={() => void off()}
        >
          Turn off on this device
        </Button>
      </div>
    </Card>
  );
}

function Devices() {
  const devices = usePushDevices();
  const refresh = useRefreshPush();
  const [removing, setRemoving] = useState<string | null>(null);

  async function remove(id: string) {
    setRemoving(id);
    try {
      await api.delete(`push/subscriptions/${id}`);
      toast.success("Device removed.");
    } catch (error) {
      toast.error(error);
    } finally {
      setRemoving(null);
      refresh();
    }
  }

  if (devices.isPending) return <Skeleton className="h-24 rounded-xl" />;
  if (devices.isError)
    return <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />;
  const active = devices.data.filter((d) => d.isActive);
  if (active.length === 0)
    return <p className="text-[15px] text-ink-muted">No device receives notifications yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
      {active.map((d) => (
        <li key={d.id} className="flex items-center gap-3 p-3">
          <Smartphone size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-navy" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[15px] font-semibold text-navy">
              {d.deviceLabel ?? "A browser"}
              {d.current ? " (this device)" : ""}
            </span>
            <span className="text-[13px] text-ink-muted">
              Added {formatDateTime(d.createdAt)}
              {d.lastSuccessAt ? ` · last delivered ${formatDateTime(d.lastSuccessAt)}` : ""}
            </span>
          </span>
          <IconButton
            label={`Remove ${d.deviceLabel ?? "device"}`}
            disabled={removing === d.id}
            onClick={() => void remove(d.id)}
          >
            <Trash2 size={18} strokeWidth={1.75} />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

export function AccountNotifications() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <BackLink />
      <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
        Notifications
      </h1>
      <p className="text-[15px] leading-[22px] text-ink-muted">
        ChooLink always keeps your notifications in the app and sends important ones by SMS. Here
        you choose whether this device also shows them on the screen.
      </p>
      <ThisDevice />
      <section aria-labelledby="devices" className="flex flex-col gap-3">
        <h2 id="devices" className="text-[18px] leading-6 font-bold text-navy">
          Devices that get notifications
        </h2>
        <Devices />
      </section>
    </div>
  );
}
