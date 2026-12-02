"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { api } from "@/lib/api/client";
import type { OrderDto } from "@/lib/api/types/order";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { communityKeys } from "./hooks";
import { orderKeys } from "@/features/orders/hooks";

type Props = {
  message: string;
  details: ApiError["details"];
};

function openRequestIds(details: ApiError["details"]) {
  return details.flatMap((detail) => {
    if (detail.field !== "openRequest") return [];
    const [requestId, orderId, extra] = detail.message.split(":");
    return requestId && orderId && !extra ? [{ requestId, orderId }] : [];
  });
}

export function CommunityRemoveDialog({
  orderId,
  communityId,
  open,
  onOpenChange,
}: {
  orderId: string;
  communityId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function remove() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { data } = await api.post<{ requested: boolean; order: OrderDto }>(
        `orders/${orderId}/cancel`,
        {
          body: reason.trim() ? { reason: reason.trim() } : {},
        },
      );
      queryClient.setQueryData(orderKeys.detail(orderId), data.order);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...orderKeys.all, "list"] }),
        queryClient.invalidateQueries({ queryKey: communityKeys.feed() }),
        communityId
          ? queryClient.invalidateQueries({ queryKey: communityKeys.detail(communityId) })
          : Promise.resolve(),
      ]);
      toast.success("Your request was removed.");
      router.replace("/orders" as Route);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Take this request down?"
      description="People will no longer see it or be able to pay for it."
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Keep request
          </Button>
          <Button variant="danger" loading={pending} loadingLabel="Removing…" onClick={remove}>
            Remove request
          </Button>
        </>
      }
    >
      <FormField label="Reason" hint="(optional)">
        {(control) => (
          <Input
            {...control}
            value={reason}
            maxLength={200}
            placeholder="Add a note if you want"
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
      {error ? <FormAlert>{error}</FormAlert> : null}
    </Dialog>
  );
}

export function CommunityLimitActions({ message, details }: Props) {
  const requests = openRequestIds(details);
  const [removeOrderId, setRemoveOrderId] = useState<string | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (requests.length === 0 || !alertRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      alertRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requests.length, message]);

  if (requests.length === 0) {
    return (
      <FormAlert>
        <span aria-live="polite">{message}</span>
      </FormAlert>
    );
  }

  return (
    <>
      <div
        ref={alertRef}
        role="alert"
        aria-live="assertive"
        className="flex scroll-mt-24 scroll-mb-32 flex-col gap-3 rounded-xl border border-danger/25 bg-danger-50 p-4 text-[14px] leading-5 text-ink"
      >
        <p>{message}</p>
        <ul className="flex flex-col gap-3">
          {requests.map(({ orderId }) => (
            <li
              key={orderId}
              className="flex flex-wrap items-center gap-2 border-t border-danger/15 pt-3"
            >
              <Button asChild size="sm" variant="outline">
                <Link href={`/orders/${orderId}` as Route}>View my request</Link>
              </Button>
              <Button asChild size="sm" variant="secondary">
                <Link href={`/orders/${orderId}?editCommunity=1` as Route}>Edit</Link>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-danger hover:bg-danger/5"
                onClick={() => setRemoveOrderId(orderId)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      </div>
      {removeOrderId ? (
        <CommunityRemoveDialog
          orderId={removeOrderId}
          communityId={requests.find((request) => request.orderId === removeOrderId)?.requestId}
          open
          onOpenChange={(open) => {
            if (!open) setRemoveOrderId(null);
          }}
        />
      ) : null}
    </>
  );
}
