"use client";

import Link from "next/link";
import { ArrowRight, Banknote, CircleCheck } from "lucide-react";
import type { OrderStatus } from "@/lib/api/types/order";
import { statusInfo } from "@/lib/format/status";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

type Props = {
  awaitingPayment: boolean;
  isHost: boolean;
  orderId: string | null;
  order: { status: OrderStatus } | null;
  compact?: boolean;
};

export function GroupPaymentState({
  awaitingPayment,
  isHost,
  orderId,
  order,
  compact = false,
}: Props) {
  if (awaitingPayment) {
    return (
      <div
        role="status"
        className={`relative isolate flex flex-col gap-3 overflow-hidden rounded-2xl border border-warning/30 bg-gradient-to-br from-warning-50 via-white to-gold-100/50 p-4 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-5 ${compact ? "sm:gap-5" : ""}`}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-12 -right-8 -z-10 size-36 rounded-full bg-gold/20 blur-2xl"
        />
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-warning/10 text-warning">
            <Banknote size={21} strokeWidth={1.8} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] leading-5 font-bold text-navy">
              {isHost ? "Awaiting payment" : "Waiting for the host to pay"}
            </p>
            <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
              {isHost
                ? "Complete payment to send the group order to the store."
                : "The group order will reach the store once payment is complete."}
            </p>
          </div>
        </div>
        {isHost && orderId ? (
          <Button asChild size={compact ? "md" : "lg"} className="w-full shrink-0 sm:w-auto">
            <Link href={`/orders/${orderId}`}>
              Pay now <ArrowRight size={17} aria-hidden />
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  if (order) {
    const { label, tone } = statusInfo("order", order.status);
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 shadow-sm">
        <CircleCheck size={16} className={tone === "success" ? "text-success" : "text-navy"} aria-hidden />
        <Badge tone={tone}>{label}</Badge>
      </span>
    );
  }

  return null;
}
