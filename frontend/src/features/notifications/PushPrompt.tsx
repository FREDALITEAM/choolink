"use client";

import { useState, useSyncExternalStore } from "react";
import { BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormAlert } from "@/components/ui/FormAlert";
import { IconButton } from "@/components/ui/IconButton";
import { errorMessage } from "@/lib/api/errors";
import { haptic } from "@/lib/pwa/environment";
import { PushSetupError, enablePush } from "@/lib/pwa/push";
import { toast } from "@/lib/toast";
import { useMe } from "@/features/auth/hooks";
import { useLocalPush, usePushConfig, useRefreshPush } from "./push";

const COPY = {
  order: {
    title: "Know when your food is ready",
    body: "Get a notification when the vendor accepts, when it's ready and when it's on the way.",
  },
  vendor: {
    title: "Hear about new orders on this device",
    body: "Get a notification for every new order, even when ChooLink isn't open.",
  },
  account: {
    title: "Notifications on this device",
    body: "Order updates, Pay for Me payments and thank-yous, even when ChooLink isn't open.",
  },
} as const;

const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const snoozeKey = (where: string) => `cl_push_snooze_${where}`;
const DISMISSED_EVENT = "cl:push-prompt-dismissed";

function readSnoozed(where: string): boolean {
  try {
    const until = Number(localStorage.getItem(snoozeKey(where)) ?? 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function subscribeToDismissals(notify: () => void) {
  window.addEventListener(DISMISSED_EVENT, notify);
  return () => window.removeEventListener(DISMISSED_EVENT, notify);
}

/**
 * A clear card that asks for notification permission only when tapped. Hidden when the browser can't do push, when the
 * user is not signed in, when the API says push can't be delivered right now, when it is already on, or during a 7-day
 * snooze. Account notification settings always remain available as the place to enable push.
 */
export function PushPrompt({ where }: { where: keyof typeof COPY }) {
  const me = useMe();
  const config = usePushConfig(Boolean(me.data));
  const local = useLocalPush();
  const refresh = useRefreshPush();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDismissiblePrompt = where !== "account";
  const snoozed = useSyncExternalStore(
    subscribeToDismissals,
    () => isDismissiblePrompt && readSnoozed(where),
    () => false,
  );

  if (!me.data) return null;
  if (snoozed) return null;
  if (!local.data?.supported) return null;
  if (local.data.subscribed && local.data.permission === "granted") return null;
  if (local.data.permission === "denied" && where === "order") return null;
  if (local.data.permission !== "denied" && (!config.data?.enabled || !config.data.publicKey))
    return null;

  async function turnOn() {
    if (!config.data) return;
    setPending(true);
    setError(null);
    try {
      await enablePush(config.data, me.data?.id ?? null);
      haptic("success");
      toast.success("Notifications are on for this device.");
      refresh();
    } catch (err) {
      setError(err instanceof PushSetupError ? err.message : errorMessage(err));
      refresh();
    } finally {
      setPending(false);
    }
  }

  function notNow() {
    try {
      localStorage.setItem(snoozeKey(where), String(Date.now() + SNOOZE_MS));
    } catch {
      // It shows again next time.
    }
    window.dispatchEvent(new Event(DISMISSED_EVENT));
  }

  return (
    <Card className="flex items-start gap-3 p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-gold-100 text-navy">
        <BellRing size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-[15px] leading-5 font-bold text-navy">{COPY[where].title}</p>
        <p className="text-[13px] leading-[18px] text-ink-muted">{COPY[where].body}</p>
        {local.data.permission === "denied" ? (
          <FormAlert tone="info">
            Notifications are blocked for ChooLink in this browser. Allow them in the site settings
            (the icon next to the address), then come back here.
          </FormAlert>
        ) : (
          <div className="flex flex-wrap gap-2">
            {config.data?.enabled && config.data.publicKey ? (
              <Button
                size="sm"
                variant="secondary"
                loading={pending}
                loadingLabel="Turning on…"
                onClick={() => void turnOn()}
              >
                Turn on notifications
              </Button>
            ) : null}
            {isDismissiblePrompt ? (
              <Button size="sm" variant="ghost" onClick={notNow}>
                Not now
              </Button>
            ) : null}
          </div>
        )}
        {local.data.permission === "denied" && isDismissiblePrompt ? (
          <Button size="sm" variant="ghost" onClick={notNow}>
            Dismiss
          </Button>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px] font-semibold text-danger">
            {error}
          </p>
        ) : null}
      </div>
      {where === "order" ? (
        <IconButton label="Dismiss" size="sm" onClick={notNow}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      ) : null}
    </Card>
  );
}
