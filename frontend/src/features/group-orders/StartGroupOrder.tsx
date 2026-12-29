"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UsersRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { useMe } from "@/features/auth/hooks";
import type { DeliveryZoneDto, PublicVendorDto } from "@/lib/api/types/marketplace";
import { errorMessage } from "@/lib/api/errors";
import { useSetting } from "@/lib/config/ConfigProvider";
import { useStartGroupOrder } from "./hooks";

export function StartGroupOrder({
  vendor,
  deliveryZones,
}: {
  vendor: PublicVendorDto;
  deliveryZones: DeliveryZoneDto[];
}) {
  const router = useRouter();
  const me = useMe();
  const enabled = useSetting("group_orders.enabled", false);
  const maxHours = useSetting("group_orders.max_hours", 24);
  const start = useStartGroupOrder();
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState("");
  const [fulfilment, setFulfilment] = useState<"PICKUP" | "DELIVERY">(
    vendor.pickupEnabled ? "PICKUP" : "DELIVERY",
  );
  const [zoneId, setZoneId] = useState(
    deliveryZones.find((zone) => zone.isActive)?.id ?? "",
  );
  const [minutes, setMinutes] = useState(60);
  const [error, setError] = useState<string | null>(null);

  if (!enabled) return null;

  const activeZones = deliveryZones.filter((zone) => zone.isActive);
  const maxMinutes = Number(maxHours) * 60;

  async function submit() {
    setError(null);
    if (!me.data) {
      router.push(`/login?next=${encodeURIComponent(`/vendors/${vendor.slug}`)}`);
      return;
    }
    try {
      const group = await start.mutateAsync({
        vendorId: vendor.id,
        title,
        fulfilment,
        ...(fulfilment === "DELIVERY" ? { deliveryZoneId: zoneId } : {}),
        closesInMinutes: minutes,
      });
      router.push(`/groups/${group.id}`);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <section className="flex flex-col gap-3">
      {!expanded ? (
        <Button
          variant="outline"
          className="w-fit border-navy/20 bg-white"
          onClick={() => setExpanded(true)}
        >
          <UsersRound size={18} aria-hidden /> Order together
        </Button>
      ) : (
        <Card className="flex flex-col gap-4 border-navy/10 bg-gradient-to-br from-white to-navy-50/60 p-4 sm:p-5">
          <div>
            <h2 className="text-[18px] font-bold text-navy">Start a group order</h2>
            <p className="mt-1 text-[14px] leading-5 text-ink-muted">
              Choose the handoff details, then invite people to add their own meals.
            </p>
          </div>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <FormField label="Group name" required>
            {(control) => (
              <Input
                {...control}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={60}
                placeholder="Lunch with the team"
              />
            )}
          </FormField>
          <FormField label="How will you get the order?">
            {(control) => (
              <select
                {...control}
                value={fulfilment}
                onChange={(event) => setFulfilment(event.target.value as "PICKUP" | "DELIVERY")}
                className="h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                {vendor.pickupEnabled ? <option value="PICKUP">Pickup</option> : null}
                {vendor.deliveryEnabled ? <option value="DELIVERY">Delivery</option> : null}
              </select>
            )}
          </FormField>
          {fulfilment === "DELIVERY" ? (
            <FormField label="Delivery area" required>
              {(control) => (
                <select
                  {...control}
                  value={zoneId}
                  onChange={(event) => setZoneId(event.target.value)}
                  className="h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
                >
                  <option value="">Choose an area</option>
                  {activeZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name} · GH₵ {zone.feeGhs}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
          ) : null}
          <FormField label="Close this group in minutes" hint={`Choose 10–${maxMinutes} minutes.`}>
            {(control) => (
              <Input
                {...control}
                type="number"
                min={10}
                max={maxMinutes}
                step={5}
                value={minutes}
                onChange={(event) => setMinutes(Number(event.target.value))}
              />
            )}
          </FormField>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setExpanded(false)} disabled={start.isPending}>
              Not now
            </Button>
            <Button
              onClick={submit}
              disabled={
                start.isPending ||
                title.trim().length < 2 ||
                minutes < 10 ||
                minutes > maxMinutes ||
                (fulfilment === "DELIVERY" && !zoneId)
              }
            >
              {start.isPending ? "Starting…" : "Start group"}
            </Button>
          </div>
        </Card>
      )}
    </section>
  );
}
