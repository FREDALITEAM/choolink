"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, MapPin, Phone, Store } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { Cloche } from "@/components/ui/Cloche";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { formatPhone } from "@/lib/format/phone";
import { OrderNumber } from "@/components/shared/OrderNumber";

// mirrors OrderService.deliveryView() in order.service.ts (GET /delivery/{token})
type DeliveryViewDto = {
  code: string;
  orderNumber: string | null;
  status: string;
  vendorName: string;
  vendorPhone: string | null;
  deliveryGuyName: string | null;
  buyerName: string;
  buyerPhone: string;
  customerNote: string | null;
  delivery: {
    town: string | null;
    area: string | null;
    landmark: string | null;
    directions: string | null;
    mapUrl: string | null;
    latitude: number | null;
    longitude: number | null;
  };
};

const LIVE = new Set(["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"]);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</dt>
      <dd className="text-[17px] leading-6 text-ink">{children}</dd>
    </div>
  );
}

function mapsLink(d: DeliveryViewDto["delivery"]): string | null {
  if (d.mapUrl) return d.mapUrl;
  if (d.latitude !== null && d.longitude !== null)
    return `https://www.google.com/maps/search/?api=1&query=${d.latitude},${d.longitude}`;
  return null;
}

/**
 * The delivery guy's one page, opened from his SMS: who to call, where to go, and a big "Delivered" button. No account,
 * no code, nothing stored.
 */
export function DeliveryView({ token }: { token: string }) {
  const view = useQuery({
    queryKey: ["delivery", token],
    queryFn: async ({ signal }) =>
      (await api.get<DeliveryViewDto>(`delivery/${token}`, { signal, noRedirect: true })).data,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    staleTime: 0,
    gcTime: 0,
  });
  const [error, setError] = useState<string | null>(null);
  const [delivered, setDelivered] = useState(false);
  const [deliveredNumber, setDeliveredNumber] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function markDelivered() {
    setPending(true);
    setError(null);
    try {
      await api.post(`delivery/${token}/delivered`, { noRedirect: true });
      setDeliveredNumber(view.data?.orderNumber ?? null);
      setDelivered(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  if (delivered) {
    return (
      <div role="status" className="flex flex-col items-center gap-4 py-10 text-center">
        <CheckCircle2 size={64} strokeWidth={1.5} className="text-success" aria-hidden />
        <h1 className="text-[24px] leading-[30px] font-bold text-navy">
          Delivered{deliveredNumber ? `. Order ${deliveredNumber} is complete` : ""}. Thank you!
        </h1>
        <p className="text-[15px] leading-[22px] text-ink-muted">
          The order is complete. You can close this page.
        </p>
      </div>
    );
  }

  if (view.isPending) return <Cloche label="Opening the delivery…" className="my-12" />;
  if (view.isError) {
    if (view.error instanceof ApiError && view.error.status === 404) {
      return (
        <EmptyState
          headingLevel={1}
          title="This delivery link has ended"
          description="It has expired, or the order is already delivered. Ask the vendor if you still have the food."
        />
      );
    }
    return (
      <ErrorState
        error={view.error}
        onRetry={() => void view.refetch()}
        retrying={view.isFetching}
      />
    );
  }

  const o = view.data;
  const d = o.delivery;
  const place = [d.area, d.town].filter(Boolean).join(", ");
  const map = mapsLink(d);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-[13px] leading-[18px] font-semibold text-ink-muted">
          Delivery for {o.vendorName}
        </p>
        {o.orderNumber ? (
          <OrderNumber orderNumber={o.orderNumber} reference={o.code} size="lg" />
        ) : (
          <h1 className="text-[28px] leading-[34px] font-bold text-navy tabular-nums">
            Order {o.code}
          </h1>
        )}
      </div>

      <Card className="flex flex-col gap-4 p-4">
        <dl className="flex flex-col gap-3">
          <Row label="Buyer">{o.buyerName}</Row>
          <Row label="Area">{place || "—"}</Row>
          {d.landmark ? <Row label="Landmark">{d.landmark}</Row> : null}
          {d.directions ? <Row label="Directions">{d.directions}</Row> : null}
          {o.customerNote ? <Row label="Note from the buyer">{o.customerNote}</Row> : null}
        </dl>
        <Button asChild size="lg" variant="secondary" fullWidth>
          <a href={`tel:${o.buyerPhone}`}>
            <Phone size={20} strokeWidth={1.75} aria-hidden />
            Call {o.buyerName.split(/\s+/)[0]} · {formatPhone(o.buyerPhone)}
          </a>
        </Button>
        {map ? (
          <Button asChild size="lg" variant="outline" fullWidth>
            <a href={map} target="_blank" rel="noopener noreferrer">
              <MapPin size={20} strokeWidth={1.75} aria-hidden />
              Open directions
              <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
            </a>
          </Button>
        ) : null}
        {o.vendorPhone ? (
          <Button asChild size="lg" variant="outline" fullWidth>
            <a
              href={`tel:${o.vendorPhone}`}
              aria-label={`Call ${o.vendorName}, ${formatPhone(o.vendorPhone)}`}
            >
              <Store size={20} strokeWidth={1.75} aria-hidden />
              Call the vendor · {formatPhone(o.vendorPhone)}
            </a>
          </Button>
        ) : null}
      </Card>

      {o.status === "COMPLETED" ? (
        <Card className="flex items-center gap-3 p-4">
          <CheckCircle2 size={28} strokeWidth={1.75} className="text-success" aria-hidden />
          <p className="text-[17px] font-semibold text-navy">This order is already delivered.</p>
        </Card>
      ) : !LIVE.has(o.status) ? (
        <Card className="p-4">
          <p className="text-[15px] leading-[22px]">
            This order isn&apos;t out for delivery any more. Check with {o.vendorName}.
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {error ? <FormAlert>{error}</FormAlert> : null}
          <NetworkButton
            size="lg"
            fullWidth
            className="h-16 text-[19px]"
            onClick={() => void markDelivered()}
            loading={pending}
            loadingLabel="Saving…"
          >
            <CheckCircle2 size={24} strokeWidth={2} aria-hidden />
            Delivered
          </NetworkButton>
          <p className="text-center text-[13px] leading-[18px] text-ink-muted">
            Tap when the food is in the buyer&apos;s hands.
          </p>
        </div>
      )}
    </div>
  );
}
